# VitalDrop — Blood Donation Application (Server API)

> **Purpose:** Modular Express.js + TypeScript + MongoDB backend powering **VitalDrop**, connecting verified blood donors with urgent hospital requests across all **64 districts and 497 upazilas** of Bangladesh.

- **Server Repository:** https://github.com/Asrafuz01/vitaldrop-server
- **Client Repository:** https://github.com/Asrafuz01/vitaldrop-client
- **Live Frontend URL:** *(Add deployed URL here after Vercel/Render deployment)*

## Architecture (Modular Pattern)
```text
src/
├── config/       # env.ts, db.ts (Mongoose + MongoClient)
├── middlewares/  # auth.middleware.ts (BetterAuth JWT + RBAC), validate.middleware.ts, error.middleware.ts
├── utils/        # appError.ts, asyncHandler.ts, security.ts
├── data/         # bd-geo.ts (64 districts & 497 upazilas from nuhil/bangladesh-geocode)
├── seed/         # seed.ts (509 users across all 497 upazilas, 35 requests, 15 fundings)
└── modules/
    ├── auth/       # BetterAuth + MongoDB Adapter + JWT (no email verify, no social login)
    ├── users/      # Public donor search, profile, admin block/unblock & role management
    ├── requests/   # Pending public requests, private details, donate flow, status/CRUD RBAC
    ├── funding/    # Stripe & SSLCommerz (real + demo fallback) funding & history
    ├── analytics/  # MongoDB aggregation KPIs + Daily/Weekly/Monthly chart series + public stats
    ├── geo/        # Public BD districts, upazilas, and blood groups endpoints
    ├── contact/    # Public Contact Us submissions
    ├── ai/         # AI Blood Donation Chatbot (Gemini + knowledge-base fallback + disclaimer)
    └── upload/     # ImageBB avatar upload proxy (inline preview fallback if key missing)
```

## Key API Endpoints
| Prefix | Description |
| :--- | :--- |
| `GET /api/health` | Service status, DB connection, environment & uptime |
| `/api/auth/*` | BetterAuth email/password sign-up, sign-in, session & JWT |
| `GET /api/geo/districts` & `/upazilas` | Official 64 districts & 497 upazilas geocode data |
| `GET /api/users/search-donors` | Public active donor search by blood group, district & upazila |
| `GET/PATCH /api/users/me` | Authenticated profile view/update (email, role & status locked) |
| `/api/users/admin/*` | Admin user list, block/unblock & role promotion |
| `/api/requests/*` | Pending public feed, private details, donate flow & RBAC CRUD |
| `/api/funding/*` | Funding history + SSLCommerz/Stripe payment endpoints |
| `GET /api/analytics/public` & `/overview` | Public impact summary + Admin/Volunteer aggregation charts |
| `POST /api/contact` | Contact Us submissions (rate-limited) |
| `POST /api/ai/chat` | AI Blood Donation Chatbot with medical disclaimer |
| `POST /api/upload/avatar` | ImageBB avatar upload proxy with magic-byte validation |

## Test Credentials (after `npm run seed`)
| Role | Email | Password |
| :--- | :--- | :--- |
| Admin | `admin@vitaldrop.org` | `Admin123` |
| Volunteer | `volunteer@vitaldrop.org` | `Volunteer123` |
| Donor | `donor@vitaldrop.org` | `Donor123` |

## Seed Coverage
- **509 users** (1 Admin, 1 Volunteer, 5 Blocked Donors, and **1 active community donor in every single one of Bangladesh's 497 upazilas across all 64 districts**)
- **35 blood donation requests** (`pending`, `inprogress`, `done`, `canceled`) across 24+ districts
- **15 paid funding contributions** (SSLCommerz & Stripe records)

## Setup
1. Copy `.env.example` to `.env` and fill in `MONGODB_URI`, `BETTER_AUTH_SECRET`, `IMGBB_API_KEY`, optional `GEMINI_API_KEY`, and `STRIPE_SECRET_KEY` / `SSLCZ_*`.
2. Run `npm install && npm run build`.
3. Seed demo data: `npm run seed`.
4. Start dev server: `npm run dev` (default port `5001`).

## npm Packages Used
`express`, `mongoose`, `mongodb`, `better-auth`, `jose`, `cors`, `helmet`, `morgan`, `cookie-parser`, `dotenv`, `zod`, `multer`, `stripe`, `sslcommerz-lts`, `@google/genai`, `typescript`, `tsx`.
