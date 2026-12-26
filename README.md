# VitalDrop — Blood Donation Application (Server API)

> **Purpose:** Modular Express.js + TypeScript + MongoDB backend powering **VitalDrop**, connecting blood donors with urgent recipients across all 64 districts and 497 upazilas of Bangladesh.

## Architecture (Modular Pattern)
```text
src/
├── config/       # env.ts, db.ts (Mongoose + MongoClient)
├── middlewares/  # auth.middleware.ts (BetterAuth JWT + RBAC), validate.middleware.ts, error.middleware.ts
├── utils/        # appError.ts, asyncHandler.ts, security.ts
├── data/         # bd-geo.ts (64 districts & 497 upazilas from nuhil/bangladesh-geocode)
├── seed/         # seed.ts (Admin, Volunteer, Donors, Requests, Fundings)
└── modules/
    ├── auth/       # BetterAuth + MongoDB Adapter + JWT (no email verify, no social login)
    ├── users/      # Public donor search, profile, admin block/unblock & role management
    ├── requests/   # Pending public requests, private details, donate flow, status/CRUD RBAC
    ├── funding/    # Stripe & SSLCommerz (real + demo fallback) funding & history
    ├── analytics/  # MongoDB aggregation KPIs + Daily/Weekly/Monthly chart series
    ├── contact/    # Public Contact Us submissions
    ├── ai/         # AI Blood Donation Chatbot (Gemini + knowledge-base fallback + disclaimer)
    └── upload/     # ImageBB avatar upload proxy (inline preview fallback if key missing)
```

## Test Credentials (after `npm run seed`)
- **Admin:** `admin@vitaldrop.org` / `Admin123`
- **Volunteer:** `volunteer@vitaldrop.org` / `Volunteer123`
- **Donor:** `donor@vitaldrop.org` / `Donor123`

## Setup
1. Copy `.env.example` to `.env` and fill in `MONGODB_URI`, `BETTER_AUTH_SECRET`, `IMGBB_API_KEY`, optional `GEMINI_API_KEY`, and `STRIPE_SECRET_KEY` / `SSLCZ_*`.
2. Run `npm install && npm run build`.
3. Optionally seed demo data: `npm run seed`.
4. Start dev server: `npm run dev` (default port `5001`).

## npm Packages Used
`express`, `mongoose`, `mongodb`, `better-auth`, `jose`, `cors`, `helmet`, `morgan`, `cookie-parser`, `dotenv`, `zod`, `multer`, `stripe`, `sslcommerz-lts`, `@google/genai`, `typescript`, `tsx`.
