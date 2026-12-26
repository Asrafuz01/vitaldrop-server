import { Request, Response, Router } from 'express';
import crypto from 'node:crypto';
import Stripe from 'stripe';
import SSLCommerzPayment from 'sslcommerz-lts';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { validateRequest } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/appError.js';
import { FundingModel } from './funding.model.js';

const router = Router();
const stripe = env.STRIPE_SECRET_KEY ? new Stripe(env.STRIPE_SECRET_KEY) : null;

const createFundSchema = z.object({
  amount: z.coerce.number().finite().min(10, 'Minimum fund amount is ৳10').max(500000),
});

function genTxn(prefix: string) {
  return `VD-${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function getSsl() {
  if (!env.SSLCZ_STORE_ID || !env.SSLCZ_STORE_PASSWD) {
    throw new AppError(503, 'SSLCommerz credentials are not configured yet.');
  }
  return new SSLCommerzPayment(env.SSLCZ_STORE_ID, env.SSLCZ_STORE_PASSWD, env.SSLCZ_IS_LIVE);
}

// Public non-secret gateway availability
router.get('/config', (_req: Request, res: Response) => {
  const hasSsl = Boolean(env.SSLCZ_STORE_ID && env.SSLCZ_STORE_PASSWD);
  const sslMode =
    hasSsl && !env.SSLCZ_DEMO_MODE
      ? env.SSLCZ_IS_LIVE
        ? 'live'
        : 'sandbox'
      : env.SSLCZ_DEMO_MODE
        ? 'demo'
        : 'unavailable';
  res.json({ success: true, data: { sslMode, stripeEnabled: Boolean(stripe) } });
});

// Private: List all paid funds & total raised
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const pageNum = Math.max(1, Number(req.query.page) || 1);
    const limitNum = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const skip = (pageNum - 1) * limitNum;

    const [items, total, agg] = await Promise.all([
      FundingModel.find({ status: 'paid' })
        .select('donorName donorEmail amount method transactionId status createdAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      FundingModel.countDocuments({ status: 'paid' }),
      FundingModel.aggregate<{ _id: null; totalAmount: number }>([
        { $match: { status: 'paid' } },
        { $group: { _id: null, totalAmount: { $sum: '$amount' } } },
      ]),
    ]);

    res.json({
      success: true,
      data: items,
      totalFunds: agg[0]?.totalAmount || 0,
      meta: { total, page: pageNum, limit: limitNum, totalPages: Math.max(1, Math.ceil(total / limitNum)) },
    });
  }),
);

// Private: Stripe PaymentIntent for funding
router.post(
  '/stripe/init',
  requireAuth,
  validateRequest(createFundSchema),
  asyncHandler(async (req: Request, res: Response) => {
    if (!stripe) throw new AppError(503, 'Stripe key is not configured on the server yet.');
    const amount = Math.round(req.body.amount);
    const transactionId = genTxn('STR');

    const fund = await FundingModel.create({
      userId: req.user!._id,
      donorName: req.user!.name,
      donorEmail: req.user!.email,
      amount,
      method: 'stripe',
      transactionId,
      status: 'pending',
    });

    const intent = await stripe.paymentIntents.create({
      amount: amount * 100,
      currency: 'bdt',
      payment_method_types: ['card'],
      receipt_email: req.user!.email,
      metadata: { fundingId: fund._id.toString(), transactionId, userId: req.user!._id.toString() },
    });

    res.status(200).json({
      success: true,
      data: {
        fundingId: fund._id.toString(),
        clientSecret: intent.client_secret,
        paymentIntentId: intent.id,
        transactionId,
        amount,
      },
    });
  }),
);

router.post(
  '/stripe/confirm',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    if (!stripe) throw new AppError(503, 'Stripe key is not configured.');
    const paymentIntentId = String(req.body.paymentIntentId || '');
    const fundingId = String(req.body.fundingId || '');
    if (!paymentIntentId || !mongoose.Types.ObjectId.isValid(fundingId)) {
      throw new AppError(400, 'Valid fundingId and paymentIntentId are required.');
    }
    const fund = await FundingModel.findById(fundingId);
    if (!fund) throw new AppError(404, 'Funding record not found.');
    if (fund.userId.toString() !== req.user!._id.toString() && req.user!.role !== 'admin') {
      throw new AppError(403, 'Forbidden.');
    }
    if (fund.status === 'paid') return res.json({ success: true, data: fund });

    const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
    if (intent.status !== 'succeeded') {
      throw new AppError(400, `Payment not succeeded (${intent.status}).`);
    }
    if (
      intent.metadata?.fundingId !== fund._id.toString() ||
      intent.metadata?.userId !== fund.userId.toString()
    ) {
      throw new AppError(400, 'PaymentIntent does not match this funding record.');
    }
    if ((intent.currency || '').toLowerCase() !== 'bdt') {
      throw new AppError(400, `Unexpected currency: ${intent.currency}`);
    }
    if ((intent.amount_received || intent.amount) < fund.amount * 100) {
      throw new AppError(400, 'Verified amount is less than the funding record amount.');
    }
    const updated = await FundingModel.findOneAndUpdate(
      { _id: fund._id, status: 'pending' },
      { $set: { status: 'paid', gatewayResponse: { stripePaymentIntentId: intent.id } } },
      { new: true },
    );
    res.json({
      success: true,
      message: 'Thank you for your generous donation!',
      data: updated || fund,
    });
  }),
);

// Private: SSLCommerz REAL init
router.post(
  '/sslcommerz/init',
  requireAuth,
  validateRequest(createFundSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const sslcz = getSsl();
    const amount = Math.round(req.body.amount);
    const transactionId = genTxn('SSL');

    await FundingModel.create({
      userId: req.user!._id,
      donorName: req.user!.name,
      donorEmail: req.user!.email,
      amount,
      method: 'sslcommerz',
      transactionId,
      status: 'pending',
    });

    const resp = (await Promise.race([
      sslcz.init({
        total_amount: amount,
        currency: 'BDT',
        tran_id: transactionId,
        success_url: `${env.SERVER_URL}/api/funding/sslcommerz/success`,
        fail_url: `${env.SERVER_URL}/api/funding/sslcommerz/fail`,
        cancel_url: `${env.SERVER_URL}/api/funding/sslcommerz/cancel`,
        ipn_url: `${env.SERVER_URL}/api/funding/sslcommerz/ipn`,
        shipping_method: 'NO',
        product_name: 'VitalDrop Blood Network Fund',
        product_category: 'Donation',
        product_profile: 'non-physical-goods',
        cus_name: req.user!.name,
        cus_email: req.user!.email,
        cus_add1: req.user!.district || 'Dhaka',
        cus_city: req.user!.district || 'Dhaka',
        cus_postcode: '1200',
        cus_country: 'Bangladesh',
        cus_phone: '01700000000',
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new AppError(504, 'SSLCommerz gateway timed out.')), 15000),
      ),
    ])) as { GatewayPageURL?: string; failedreason?: string };

    if (!resp?.GatewayPageURL) {
      throw new AppError(502, resp?.failedreason || 'Failed to initiate SSLCommerz session.');
    }

    res.json({ success: true, data: { gatewayUrl: resp.GatewayPageURL, transactionId } });
  }),
);

async function verifySsl(body: Record<string, unknown>) {
  const tranId = typeof body.tran_id === 'string' ? body.tran_id : '';
  const valId = typeof body.val_id === 'string' ? body.val_id : '';
  if (!tranId || !valId) return false;
  const fund = await FundingModel.findOne({ transactionId: tranId });
  if (!fund) return false;
  if (fund.status === 'paid') return true;
  const validation = (await getSsl().validate({ val_id: valId })) as Record<string, unknown>;
  const currency = String(validation?.currency_type || validation?.currency || 'BDT').toUpperCase();
  const ok =
    ['VALID', 'VALIDATED'].includes(String(validation?.status || '').toUpperCase()) &&
    String(validation?.tran_id || '') === tranId &&
    currency === 'BDT' &&
    Number(validation?.currency_amount ?? validation?.amount ?? 0) + 0.01 >= fund.amount;
  if (!ok) {
    await FundingModel.updateOne({ _id: fund._id, status: 'pending' }, { $set: { status: 'failed' } });
    return false;
  }
  await FundingModel.findOneAndUpdate(
    { _id: fund._id, status: 'pending' },
    { $set: { status: 'paid', gatewayResponse: validation } },
  );
  return true;
}

router.post('/sslcommerz/success', async (req: Request, res: Response) => {
  const ok = await verifySsl(req.body as Record<string, unknown>).catch(() => false);
  res.redirect(`${env.CLIENT_URL}/funding?status=${ok ? 'success' : 'failed'}`);
});
router.post('/sslcommerz/fail', async (req: Request, res: Response) => {
  const tranId = typeof req.body.tran_id === 'string' ? req.body.tran_id : '';
  if (tranId) await FundingModel.updateOne({ transactionId: tranId, status: 'pending' }, { $set: { status: 'failed' } });
  res.redirect(`${env.CLIENT_URL}/funding?status=failed`);
});
router.post('/sslcommerz/cancel', async (req: Request, res: Response) => {
  const tranId = typeof req.body.tran_id === 'string' ? req.body.tran_id : '';
  if (tranId) await FundingModel.updateOne({ transactionId: tranId, status: 'pending' }, { $set: { status: 'failed' } });
  res.redirect(`${env.CLIENT_URL}/funding?status=cancelled`);
});
router.post('/sslcommerz/ipn', async (req: Request, res: Response) => {
  const ok = await verifySsl(req.body as Record<string, unknown>).catch(() => false);
  res.status(ok ? 200 : 400).json({ success: ok });
});

// Private: SSLCommerz Demo Fallback (when keys aren't set yet; controlled by SSLCZ_DEMO_MODE)
router.post(
  '/sslcommerz/demo-init',
  requireAuth,
  validateRequest(createFundSchema),
  asyncHandler(async (req: Request, res: Response) => {
    if (!env.SSLCZ_DEMO_MODE) {
      throw new AppError(403, 'Demo mode is disabled. Use real SSLCommerz or Stripe.');
    }
    const amount = Math.round(req.body.amount);
    const transactionId = genTxn('SSL-DEMO');
    const fund = await FundingModel.create({
      userId: req.user!._id,
      donorName: req.user!.name,
      donorEmail: req.user!.email,
      amount,
      method: 'sslcommerz',
      transactionId,
      status: 'pending',
      gatewayResponse: { mode: 'sandbox-demo' },
    });
    res.json({ success: true, data: { fundingId: fund._id.toString(), transactionId, amount } });
  }),
);

router.post(
  '/sslcommerz/demo-confirm',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    if (!env.SSLCZ_DEMO_MODE) throw new AppError(403, 'Demo mode is disabled.');
    const transactionId = String(req.body.transactionId || '');
    const channel = String(req.body.channel || 'bkash').slice(0, 24);
    const action = req.body.action === 'fail' ? 'fail' : 'success';

    const fund = await FundingModel.findOne({ transactionId, userId: req.user!._id });
    if (!fund) throw new AppError(404, 'Funding transaction not found.');
    if (fund.status === 'paid') return res.json({ success: true, data: fund });

    if (action === 'fail') {
      await FundingModel.updateOne({ _id: fund._id, status: 'pending' }, { $set: { status: 'failed' } });
      return res.json({ success: false, message: 'Simulated payment failed.' });
    }
    const updated = await FundingModel.findOneAndUpdate(
      { _id: fund._id, status: 'pending' },
      {
        $set: {
          status: 'paid',
          gatewayResponse: { mode: 'sandbox-demo', channel, verifiedAt: new Date().toISOString() },
        },
      },
      { new: true },
    );
    if (!updated) return res.status(400).json({ success: false, message: 'Transaction already closed.' });
    res.json({ success: true, message: 'Thank you for supporting VitalDrop!', data: updated });
  }),
);

export const fundingRoutes = router;
