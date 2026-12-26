import { Request, Response, Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { UserModel } from '../users/user.model.js';
import { DonationRequestModel } from '../requests/request.model.js';
import { FundingModel } from '../funding/funding.model.js';

const router = Router();

// Public: lightweight community impact counts (no PII)
router.get(
  '/public',
  asyncHandler(async (_req: Request, res: Response) => {
    const [activeDonors, pendingRequests, fulfilledRequests, districtsCovered] = await Promise.all([
      UserModel.countDocuments({ role: 'donor', status: 'active' }),
      DonationRequestModel.countDocuments({ status: 'pending' }),
      DonationRequestModel.countDocuments({ status: 'done' }),
      UserModel.distinct('district', { status: 'active', district: { $ne: '' } }),
    ]);

    res.json({
      success: true,
      data: {
        activeDonors,
        pendingRequests,
        fulfilledRequests,
        districtsCovered: districtsCovered.length,
      },
    });
  }),
);

// Admin & Volunteer Dashboard Stats + Daily/Weekly/Monthly Aggregation Charts
router.get(
  '/overview',
  requireAuth,
  requireRole('admin', 'volunteer'),
  asyncHandler(async (req: Request, res: Response) => {
    const granularity =
      req.query.granularity === 'daily' || req.query.granularity === 'monthly'
        ? req.query.granularity
        : 'weekly';

    const now = new Date();
    const start = new Date(now);
    let dateFormat = '%Y-%U';
    if (granularity === 'daily') {
      start.setDate(now.getDate() - 13);
      dateFormat = '%Y-%m-%d';
    } else if (granularity === 'weekly') {
      start.setDate(now.getDate() - 77); // 12 weeks
      dateFormat = '%Y-W%V';
    } else {
      start.setMonth(now.getMonth() - 11);
      start.setDate(1);
      dateFormat = '%Y-%m';
    }

    const [totalDonors, totalRequests, pendingRequests, fundingAgg, statusAgg, seriesAgg] =
      await Promise.all([
        UserModel.countDocuments({ role: 'donor' }),
        DonationRequestModel.countDocuments({}),
        DonationRequestModel.countDocuments({ status: 'pending' }),
        FundingModel.aggregate<{ _id: null; total: number }>([
          { $match: { status: 'paid' } },
          { $group: { _id: null, total: { $sum: '$amount' } } },
        ]),
        DonationRequestModel.aggregate<{ _id: string; count: number }>([
          { $group: { _id: '$status', count: { $sum: 1 } } },
        ]),
        DonationRequestModel.aggregate<{
          _id: string;
          requests: number;
          fulfilled: number;
        }>([
          { $match: { createdAt: { $gte: start } } },
          {
            $group: {
              _id: { $dateToString: { format: dateFormat, date: '$createdAt' } },
              requests: { $sum: 1 },
              fulfilled: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } },
            },
          },
          { $sort: { _id: 1 } },
          { $project: { _id: 0, label: '$_id', requests: 1, fulfilled: 1 } },
        ]),
      ]);

    const statusCounts = { pending: 0, inprogress: 0, done: 0, canceled: 0 };
    for (const s of statusAgg) {
      if (s._id in statusCounts) statusCounts[s._id as keyof typeof statusCounts] = s.count;
    }

    res.json({
      success: true,
      data: {
        totalDonors,
        totalRequests,
        pendingRequests,
        totalFunding: fundingAgg[0]?.total || 0,
        statusCounts,
        chart: seriesAgg,
        granularity,
      },
    });
  }),
);

export const analyticsRoutes = router;
