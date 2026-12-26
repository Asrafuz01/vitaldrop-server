import { Request, Response, Router } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import {
  requireActiveUser,
  requireAuth,
  requireRole,
} from '../../middlewares/auth.middleware.js';
import { validateRequest } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { safeContainsRegex } from '../../utils/security.js';
import { AppError } from '../../utils/appError.js';
import { DonationRequestModel } from './request.model.js';

const router = Router();
const VALID_BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

const createRequestSchema = z.object({
  recipientName: z.string().trim().min(2, 'Recipient name is required').max(100),
  recipientDistrict: z.string().trim().min(2, 'District is required').max(80),
  recipientUpazila: z.string().trim().min(2, 'Upazila is required').max(80),
  hospitalName: z.string().trim().min(2, 'Hospital name is required').max(140),
  fullAddress: z.string().trim().min(4, 'Full address is required').max(250),
  bloodGroup: z.enum(VALID_BLOOD_GROUPS),
  donationDate: z.string().trim().min(6, 'Donation date is required').max(30),
  donationTime: z.string().trim().min(3, 'Donation time is required').max(20),
  requestMessage: z.string().trim().min(8, 'Please explain why blood is needed (min 8 chars)').max(1500),
});

const updateRequestSchema = createRequestSchema.partial();

const statusUpdateSchema = z.object({
  status: z.enum(['pending', 'inprogress', 'done', 'canceled']),
});

// Public: Pending blood donation requests ONLY
router.get(
  '/public',
  asyncHandler(async (req: Request, res: Response) => {
    const { bloodGroup, district, page = '1', limit = '9' } = req.query;
    const filter: Record<string, unknown> = { status: 'pending' };

    if (typeof bloodGroup === 'string' && bloodGroup.trim()) {
      const bg = bloodGroup.trim().toUpperCase();
      if ((VALID_BLOOD_GROUPS as readonly string[]).includes(bg)) {
        filter.bloodGroup = bg;
      }
    }
    if (typeof district === 'string' && district.trim()) {
      filter.recipientDistrict = safeContainsRegex(district);
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(30, Math.max(1, Number(limit) || 9));
    const skip = (pageNum - 1) * limitNum;

    const [items, total] = await Promise.all([
      DonationRequestModel.find(filter)
        .select('recipientName recipientDistrict recipientUpazila hospitalName bloodGroup donationDate donationTime status createdAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      DonationRequestModel.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: items,
      meta: { total, page: pageNum, limit: limitNum, totalPages: Math.max(1, Math.ceil(total / limitNum)) },
    });
  }),
);

// Private: Logged-in user's own donation requests (supports status filter & pagination, limit=3 for home)
router.get(
  '/my',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const { status, search, page = '1', limit = '8' } = req.query;
    const filter: Record<string, unknown> = { requesterId: req.user!._id };

    if (typeof status === 'string' && ['pending', 'inprogress', 'done', 'canceled'].includes(status)) {
      filter.status = status;
    }
    if (typeof search === 'string' && search.trim()) {
      const rx = safeContainsRegex(search);
      filter.$or = [{ recipientName: rx }, { recipientDistrict: rx }, { hospitalName: rx }];
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(50, Math.max(1, Number(limit) || 8));
    const skip = (pageNum - 1) * limitNum;

    const [items, total] = await Promise.all([
      DonationRequestModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      DonationRequestModel.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: items,
      meta: { total, page: pageNum, limit: limitNum, totalPages: Math.max(1, Math.ceil(total / limitNum)) },
    });
  }),
);

// Private (Admin & Volunteer): All blood donation requests with filtering & pagination
router.get(
  '/all',
  requireAuth,
  requireRole('admin', 'volunteer'),
  asyncHandler(async (req: Request, res: Response) => {
    const { status, search, page = '1', limit = '8' } = req.query;
    const filter: Record<string, unknown> = {};

    if (typeof status === 'string' && ['pending', 'inprogress', 'done', 'canceled'].includes(status)) {
      filter.status = status;
    }
    if (typeof search === 'string' && search.trim()) {
      const rx = safeContainsRegex(search);
      filter.$or = [
        { recipientName: rx },
        { recipientDistrict: rx },
        { hospitalName: rx },
        { requesterName: rx },
      ];
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(50, Math.max(1, Number(limit) || 8));
    const skip = (pageNum - 1) * limitNum;

    const [items, total] = await Promise.all([
      DonationRequestModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      DonationRequestModel.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: items,
      meta: { total, page: pageNum, limit: limitNum, totalPages: Math.max(1, Math.ceil(total / limitNum)) },
    });
  }),
);

// Private: Single donation request details
router.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(id)) throw new AppError(400, 'Invalid request ID.');

    const doc = await DonationRequestModel.findById(id).lean();
    if (!doc) throw new AppError(404, 'Donation request not found.');
    res.json({ success: true, data: doc });
  }),
);

// Private: Create donation request (ACTIVE users only; status strictly set to 'pending' server-side)
router.post(
  '/',
  requireAuth,
  requireActiveUser,
  validateRequest(createRequestSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const user = req.user!;
    const created = await DonationRequestModel.create({
      requesterId: user._id,
      requesterName: user.name,
      requesterEmail: user.email,
      recipientName: req.body.recipientName,
      recipientDistrict: req.body.recipientDistrict,
      recipientUpazila: req.body.recipientUpazila,
      hospitalName: req.body.hospitalName,
      fullAddress: req.body.fullAddress,
      bloodGroup: req.body.bloodGroup,
      donationDate: req.body.donationDate,
      donationTime: req.body.donationTime,
      requestMessage: req.body.requestMessage,
      status: 'pending', // Always default pending server-side
      donorId: null,
      donorName: '',
      donorEmail: '',
    });

    res.status(201).json({
      success: true,
      message: 'Blood donation request created successfully.',
      data: created,
    });
  }),
);

// Private: Donor confirms donation (atomic pending -> inprogress, stores donor info)
router.post(
  '/:id/donate',
  requireAuth,
  requireActiveUser,
  asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(id)) throw new AppError(400, 'Invalid request ID.');

    const existing = await DonationRequestModel.findById(id);
    if (!existing) throw new AppError(404, 'Donation request not found.');
    if (existing.status !== 'pending') {
      throw new AppError(400, `This request is already ${existing.status}.`);
    }

    const updated = await DonationRequestModel.findOneAndUpdate(
      { _id: id, status: 'pending' },
      {
        $set: {
          status: 'inprogress',
          donorId: req.user!._id,
          donorName: req.user!.name,
          donorEmail: req.user!.email,
        },
      },
      { new: true },
    );

    if (!updated) {
      throw new AppError(409, 'Another donor just pledged to this request.');
    }

    res.json({
      success: true,
      message: 'Thank you for pledging! Status updated to In Progress.',
      data: updated,
    });
  }),
);

// Private: Update status (Donor: own inprogress -> done/canceled; Volunteer: any status; Admin: any status)
router.patch(
  '/:id/status',
  requireAuth,
  requireActiveUser,
  validateRequest(statusUpdateSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(id)) throw new AppError(400, 'Invalid request ID.');

    const doc = await DonationRequestModel.findById(id);
    if (!doc) throw new AppError(404, 'Donation request not found.');

    const user = req.user!;
    const nextStatus = req.body.status as 'pending' | 'inprogress' | 'done' | 'canceled';

    if (user.role === 'admin' || user.role === 'volunteer') {
      doc.status = nextStatus;
      if (nextStatus === 'pending') {
        doc.donorId = null;
        doc.donorName = '';
        doc.donorEmail = '';
      }
      await doc.save();
      return res.json({ success: true, message: `Status updated to ${nextStatus}.`, data: doc });
    }

    // Donor can only transition their OWN request from inprogress -> done | canceled
    if (doc.requesterId.toString() !== user._id.toString()) {
      throw new AppError(403, 'You can only update your own donation requests.');
    }
    if (doc.status !== 'inprogress') {
      throw new AppError(400, 'Only in-progress requests can be marked Done or Canceled.');
    }
    if (!['done', 'canceled'].includes(nextStatus)) {
      throw new AppError(400, 'Status can only be changed to Done or Canceled.');
    }

    doc.status = nextStatus;
    await doc.save();
    res.json({ success: true, message: `Request marked as ${nextStatus}.`, data: doc });
  }),
);

// Private: Edit donation request (Owner OR Admin — Volunteers strictly blocked!)
router.patch(
  '/:id',
  requireAuth,
  requireActiveUser,
  validateRequest(updateRequestSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(id)) throw new AppError(400, 'Invalid request ID.');

    const doc = await DonationRequestModel.findById(id);
    if (!doc) throw new AppError(404, 'Donation request not found.');

    const user = req.user!;
    if (user.role === 'volunteer') {
      throw new AppError(403, 'Volunteers can only view requests and update their status.');
    }
    if (user.role !== 'admin' && doc.requesterId.toString() !== user._id.toString()) {
      throw new AppError(403, 'You can only edit your own donation requests.');
    }

    const allowed = [
      'recipientName',
      'recipientDistrict',
      'recipientUpazila',
      'hospitalName',
      'fullAddress',
      'bloodGroup',
      'donationDate',
      'donationTime',
      'requestMessage',
    ] as const;

    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        (doc as unknown as Record<string, unknown>)[key] = req.body[key];
      }
    }
    await doc.save();

    res.json({ success: true, message: 'Donation request updated successfully.', data: doc });
  }),
);

// Private: Delete donation request (Owner OR Admin — Volunteers strictly blocked!)
router.delete(
  '/:id',
  requireAuth,
  requireActiveUser,
  asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(id)) throw new AppError(400, 'Invalid request ID.');

    const doc = await DonationRequestModel.findById(id);
    if (!doc) throw new AppError(404, 'Donation request not found.');

    const user = req.user!;
    if (user.role === 'volunteer') {
      throw new AppError(403, 'Volunteers are not allowed to delete donation requests.');
    }
    if (user.role !== 'admin' && doc.requesterId.toString() !== user._id.toString()) {
      throw new AppError(403, 'You can only delete your own donation requests.');
    }

    await doc.deleteOne();
    res.json({ success: true, message: 'Donation request deleted.' });
  }),
);

export const requestRoutes = router;
