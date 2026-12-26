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

function hasValidImageMagic(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  // GIF: 47 49 46 38
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return true;
  // WEBP: RIFF....WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return true;
  return false;
}

// Upload user avatar to ImageBB (key kept strictly on server OR gracefully explained if not set yet)
router.post(
  '/avatar',
  upload.single('image'),
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.file) throw new AppError(400, 'Please select an image file to upload.');
    if (!hasValidImageMagic(req.file.buffer)) {
      throw new AppError(400, 'Invalid image file signature. Upload a real JPG, PNG, WEBP, or GIF image.');
    }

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
