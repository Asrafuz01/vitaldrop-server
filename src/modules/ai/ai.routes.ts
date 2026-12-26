import { Request, Response, Router } from 'express';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { validateRequest } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { env } from '../../config/env.js';

const router = Router();

const MEDICAL_DISCLAIMER =
  'Note: This information is for general educational purposes only. Always consult a qualified doctor or blood bank physician for personal medical advice.';

const chatSchema = z.object({
  message: z.string().trim().min(1, 'Please type a question.').max(800),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(1200),
      }),
    )
    .max(8)
    .optional()
    .default([]),
});

function buildFallbackReply(msg: string): string {
  const q = msg.toLowerCase();
  if (/eligib|who can|age|weight|যোগ্য|কারা দিতে/.test(q)) {
    return (
      `Generally, healthy adults can donate blood if they:\n` +
      `• Are aged **18–60 years** (some banks allow up to 65)\n` +
      `• Weigh at least **50 kg (110 lbs)**\n` +
      `• Have normal hemoglobin, blood pressure, and no active infection or fever\n` +
      `• Wait at least **3–4 months (90–120 days)** between whole blood donations\n\n` +
      `${MEDICAL_DISCLAIMER}`
    );
  }
  if (/prepar|before|eat|drink|sleep|আগে|প্রস্তুতি/.test(q)) {
    return (
      `Before donating blood:\n` +
      `• Get a full night of sleep (**7–8 hours**)\n` +
      `• Eat a light, iron-rich meal **2–3 hours** beforehand (avoid heavy fried/fatty foods)\n` +
      `• Drink plenty of water (**500 ml** extra before arrival)\n` +
      `• Bring a valid photo ID and avoid alcohol or smoking for 24 hours prior\n\n` +
      `${MEDICAL_DISCLAIMER}`
    );
  }
  if (/after|care|dizzy|rest|পরে|যত্ন/.test(q)) {
    return (
      `After donating blood:\n` +
      `• Rest for **10–15 minutes** and enjoy a light snack + juice/water\n` +
      `• Drink extra fluids over the next **24–48 hours**\n` +
      `• Keep the bandage on for **4–6 hours** and avoid heavy lifting for 24 hours\n` +
      `• If you feel dizzy, lie down with your feet raised and alert staff immediately\n\n` +
      `${MEDICAL_DISCLAIMER}`
    );
  }
  if (/process|step|how long|hurt|pain|প্রক্রিয়া|কতক্ষণ/.test(q)) {
    return (
      `The whole blood donation process typically takes **30–45 minutes** (the actual draw is only **8–10 minutes**):\n` +
      `1. Registration & brief health questionnaire\n` +
      `2. Mini checkup (blood pressure, pulse, hemoglobin, weight)\n` +
      `3. Sterile single-use needle donation (~350–450 ml)\n` +
      `4. 10–15 minutes of rest & refreshments before leaving\n\n` +
      `${MEDICAL_DISCLAIMER}`
    );
  }
  if (/compat|group|type|o-|ab\+|গ্রুপ|রক্তের/.test(q)) {
    return (
      `Quick blood group compatibility guide (red blood cells):\n` +
      `• **O−** is the universal red cell donor\n` +
      `• **AB+** is the universal red cell recipient\n` +
      `• **A+** can donate to A+, AB+ | **B+** to B+, AB+\n` +
      `• Final matching is always confirmed by hospital cross-matching\n\n` +
      `${MEDICAL_DISCLAIMER}`
    );
  }
  return (
    `I can help with **blood donation eligibility, preparation, the donation process, aftercare, and blood group compatibility**.\n` +
    `Try asking: *"Who is eligible to donate blood?"*, *"How should I prepare?"*, or *"What should I do after donating?"*\n\n` +
    `${MEDICAL_DISCLAIMER}`
  );
}

router.post(
  '/chat',
  validateRequest(chatSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const { message, history } = req.body as z.infer<typeof chatSchema>;

    if (!env.GEMINI_API_KEY || env.GEMINI_API_KEY.includes('your_gemini')) {
      return res.json({
        success: true,
        reply: buildFallbackReply(message),
        source: 'knowledge-base',
      });
    }

    try {
      const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
      const systemInstruction = `You are VitalDrop Assistant, a calm, helpful blood donation guide for Bangladesh.
Answer clearly and concisely about donor eligibility, preparation, the donation process, aftercare, and general blood group compatibility (support English, Bangla, and Banglish naturally).
Do NOT diagnose illnesses, prescribe medication, or clear a specific person medically.
Always end every reply with a short reminder to consult a healthcare professional or blood bank doctor for personal medical advice.`;

      const contents = [
        ...history.map((h) => ({
          role: h.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: h.content }],
        })),
        { role: 'user', parts: [{ text: message }] },
      ];

      const response = await ai.models.generateContent({
        model: env.GEMINI_MODEL,
        contents,
        config: { systemInstruction, temperature: 0.4, maxOutputTokens: 450 },
      });

      const reply = response.text?.trim() || buildFallbackReply(message);
      res.json({ success: true, reply, source: 'gemini' });
    } catch {
      res.json({
        success: true,
        reply: buildFallbackReply(message),
        source: 'knowledge-base',
      });
    }
  }),
);

export const aiRoutes = router;
