import { Request, Response, Router } from 'express';
import multer from 'multer';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/appError.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB max avatar
  fileFilter: (_req, file, cb) => {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype)) {
      return cb(new AppError(400, 'Only JPG, PNG, WEBP, or GIF images are allowed.'));
    }
    cb(null, true);
  },
});

// Upload user avatar to ImageBB (key kept strictly on server OR gracefully explained if not set yet)
router.post(
  '/avatar',
  upload.single('image'),
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.file) throw new AppError(400, 'Please select an image file to upload.');

    if (!env.IMGBB_API_KEY || env.IMGBB_API_KEY.includes('your_imgbb')) {
      // Safe local preview notice while IMGBB_API_KEY is still a placeholder
      const base64Preview = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
      return res.status(200).json({
        success: true,
        data: {
          url: base64Preview,
          provider: 'inline-preview',
          note: 'IMGBB_API_KEY is not configured yet — saved inline preview for local testing. Add IMGBB_API_KEY in .env to upload via ImageBB.',
        },
      });
    }

    const base64 = req.file.buffer.toString('base64');
    const body = new URLSearchParams();
    body.append('image', base64);

    const imgbbRes = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(env.IMGBB_API_KEY)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    const json = (await imgbbRes.json()) as {
      success?: boolean;
      data?: { url?: string; display_url?: string };
      error?: { message?: string };
    };

    if (!imgbbRes.ok || !json.success || !json.data?.display_url) {
      throw new AppError(502, json.error?.message || 'ImageBB upload failed. Please try again.');
    }

    res.status(200).json({
      success: true,
      data: { url: json.data.display_url, provider: 'imgbb' },
    });
  }),
);

export const uploadRoutes = router;
