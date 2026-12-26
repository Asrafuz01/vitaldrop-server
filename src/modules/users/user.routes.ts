import { Request, Response, Router } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import {
  invalidateUserCache,
  requireAuth,
  requireRole,
} from '../../middlewares/auth.middleware.js';
import { validateRequest } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { isSafeAvatarUrl, safeContainsRegex } from '../../utils/security.js';
import { AppError } from '../../utils/appError.js';
import { UserModel } from './user.model.js';

const router = Router();
const VALID_BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  avatar: z
    .string()
    .max(3_000_000)
    .refine(isSafeAvatarUrl, 'Avatar must be a valid HTTP(S) URL or safe image upload.')
    .optional(),
  bloodGroup: z.enum(VALID_BLOOD_GROUPS).optional(),
  district: z.string().trim().min(1).max(80).optional(),
  upazila: z.string().trim().min(1).max(80).optional(),
});

const statusSchema = z.object({
  status: z.enum(['active', 'blocked']),
});

const roleSchema = z.object({
  role: z.enum(['donor', 'volunteer', 'admin']),
});

// Public: Search active donors by bloodGroup, district, upazila (returns safe fields only)
router.get(
  '/search-donors',
  asyncHandler(async (req: Request, res: Response) => {
    const { bloodGroup, district, upazila } = req.query;
    const filter: Record<string, unknown> = { status: 'active' };

    if (typeof bloodGroup === 'string' && bloodGroup.trim()) {
      const bg = bloodGroup.trim().toUpperCase();
      if ((VALID_BLOOD_GROUPS as readonly string[]).includes(bg)) {
        filter.bloodGroup = bg;
      }
    }
    if (typeof district === 'string' && district.trim()) {
      filter.district = safeContainsRegex(district);
    }
    if (typeof upazila === 'string' && upazila.trim()) {
      filter.upazila = safeContainsRegex(upazila);
    }

    const donors = await UserModel.find(filter)
      .select('name email avatar bloodGroup district upazila status createdAt')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.json({ success: true, data: donors });
  }),
);

// Private: current logged-in profile
router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const user = await UserModel.findById(req.user!._id);
    res.json({ success: true, data: user });
  }),
);

// Private: update own profile (email, role, status strictly read-only)
router.patch(
  '/me',
  requireAuth,
  validateRequest(updateProfileSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const allowed: Record<string, unknown> = {};
    for (const key of ['name', 'avatar', 'bloodGroup', 'district', 'upazila'] as const) {
      if (req.body[key] !== undefined) allowed[key] = req.body[key];
    }

    const updated = await UserModel.findByIdAndUpdate(
      req.user!._id,
      { $set: allowed },
      { new: true, runValidators: true },
    );
    invalidateUserCache(req.user!._id.toString());
    res.json({ success: true, message: 'Profile updated successfully.', data: updated });
  }),
);

// Admin: list all users with status filter & pagination
router.get(
  '/admin/list',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req: Request, res: Response) => {
    const { status, search, page = '1', limit = '10' } = req.query;
    const filter: Record<string, unknown> = {};

    if (typeof status === 'string' && ['active', 'blocked'].includes(status)) {
      filter.status = status;
    }
    if (typeof search === 'string' && search.trim()) {
      const rx = safeContainsRegex(search);
      filter.$or = [{ name: rx }, { email: rx }, { district: rx }];
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(50, Math.max(1, Number(limit) || 10));
    const skip = (pageNum - 1) * limitNum;

    const [users, total, countsAgg] = await Promise.all([
      UserModel.find(filter)
        .select('name email avatar bloodGroup district upazila role status createdAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      UserModel.countDocuments(filter),
      UserModel.aggregate<{ _id: string; count: number }>([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    const summary = { all: 0, active: 0, blocked: 0 };
    for (const c of countsAgg) {
      summary.all += c.count;
      if (c._id === 'active') summary.active = c.count;
      if (c._id === 'blocked') summary.blocked = c.count;
    }

    res.json({
      success: true,
      data: users,
      summary,
      meta: { total, page: pageNum, limit: limitNum, totalPages: Math.max(1, Math.ceil(total / limitNum)) },
    });
  }),
);

// Admin: block / unblock a user
router.patch(
  '/admin/:id/status',
  requireAuth,
  requireRole('admin'),
  validateRequest(statusSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(id)) throw new AppError(400, 'Invalid user ID.');
    if (id === req.user!._id.toString() && req.body.status === 'blocked') {
      throw new AppError(400, 'You cannot block your own admin account.');
    }

    const target = await UserModel.findByIdAndUpdate(
      id,
      { $set: { status: req.body.status } },
      { new: true },
    );
    if (!target) throw new AppError(404, 'User not found.');
    invalidateUserCache(id);

    res.json({
      success: true,
      message: `${target.name} is now ${target.status}.`,
      data: target,
    });
  }),
);

// Admin: promote user role (donor -> volunteer / admin)
router.patch(
  '/admin/:id/role',
  requireAuth,
  requireRole('admin'),
  validateRequest(roleSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(id)) throw new AppError(400, 'Invalid user ID.');
    if (id === req.user!._id.toString() && req.body.role !== 'admin') {
      throw new AppError(400, 'You cannot remove your own admin role.');
    }

    const target = await UserModel.findByIdAndUpdate(
      id,
      { $set: { role: req.body.role } },
      { new: true },
    );
    if (!target) throw new AppError(404, 'User not found.');
    invalidateUserCache(id);

    res.json({
      success: true,
      message: `${target.name}'s role updated to ${target.role}.`,
      data: target,
    });
  }),
);

export const userRoutes = router;
