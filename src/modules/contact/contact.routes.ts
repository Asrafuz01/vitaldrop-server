import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { validateRequest } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ContactMessageModel } from './contact.model.js';

const router = Router();

const contactSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  phone: z.string().trim().min(7, 'Valid phone number is required').max(30),
  district: z.string().trim().max(80).optional().default(''),
  message: z.string().trim().min(5, 'Please enter your message').max(1200),
});

router.post(
  '/',
  validateRequest(contactSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const saved = await ContactMessageModel.create(req.body);
    res.status(201).json({
      success: true,
      message: 'Message received! Our emergency team will reach out shortly.',
      data: { id: saved._id },
    });
  }),
);

export const contactRoutes = router;
