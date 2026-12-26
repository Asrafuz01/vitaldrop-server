import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { jwt, bearer } from 'better-auth/plugins';
import { createAuthMiddleware, APIError } from 'better-auth/api';
import type { Db, MongoClient } from 'mongodb';
import { env } from '../../config/env.js';
import { isSafeAvatarUrl } from '../../utils/security.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const PROTECTED_FIELDS = ['role', 'status', 'emailVerified'] as const;

export type AuthInstance = ReturnType<typeof createAuthInstance>;

let authInstance: AuthInstance | null = null;

function createAuthInstance(db: Db, client: MongoClient) {
  const isProd = env.NODE_ENV === 'production';

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    basePath: '/api/auth',
    trustedOrigins: env.CLIENT_ORIGINS,
    database: mongodbAdapter(db, { client }),
    user: {
      modelName: 'users',
      fields: {
        image: 'avatar',
      },
      additionalFields: {
        bloodGroup: { type: 'string', required: false, defaultValue: 'O+', input: true },
        district: { type: 'string', required: false, defaultValue: '', input: true },
        upazila: { type: 'string', required: false, defaultValue: '', input: true },
        role: { type: 'string', required: false, defaultValue: 'donor', input: false },
        status: { type: 'string', required: false, defaultValue: 'active', input: false },
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 6,
      autoSignIn: true,
      requireEmailVerification: false, // Explicitly disabled per assignment rule
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    account: {
      storeStateStrategy: 'database',
    },
    advanced: {
      useSecureCookies: isProd,
      defaultCookieAttributes: {
        sameSite: isProd ? 'none' : 'lax',
        secure: isProd,
        httpOnly: true,
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const u = user as Record<string, unknown>;
            const rawBg = typeof u.bloodGroup === 'string' ? u.bloodGroup.trim().toUpperCase() : 'O+';
            return {
              data: {
                ...user,
                bloodGroup: VALID_BLOOD_GROUPS.includes(rawBg) ? rawBg : 'O+',
                district: typeof u.district === 'string' ? u.district.trim() : '',
                upazila: typeof u.upazila === 'string' ? u.upazila.trim() : '',
                role: 'donor', // Default role strictly enforced server-side
                status: 'active', // Default status strictly enforced server-side
              },
            };
          },
        },
        update: {
          before: async (data) => {
            const copy = { ...(data as Record<string, unknown>) };
            for (const f of PROTECTED_FIELDS) delete copy[f];
            return { data: copy };
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const body = (ctx.body as Record<string, unknown> | undefined) || {};
        if (ctx.path === '/sign-up/email') {
          const name = typeof body.name === 'string' ? body.name.trim() : '';
          const email = typeof body.email === 'string' ? body.email.trim() : '';
          const password = typeof body.password === 'string' ? body.password : '';
          if (name.length < 2 || name.length > 80) {
            throw new APIError('BAD_REQUEST', { message: 'Name must be between 2 and 80 characters.' });
          }
          if (!EMAIL_REGEX.test(email)) {
            throw new APIError('BAD_REQUEST', { message: 'Please enter a valid email address.' });
          }
          if (password.length < 6) {
            throw new APIError('BAD_REQUEST', { message: 'Password must be at least 6 characters.' });
          }
          if (body.bloodGroup && !VALID_BLOOD_GROUPS.includes(String(body.bloodGroup).trim().toUpperCase())) {
            throw new APIError('BAD_REQUEST', { message: 'Invalid blood group selected.' });
          }
          if (typeof body.image === 'string' && body.image && !isSafeAvatarUrl(body.image)) {
            throw new APIError('BAD_REQUEST', { message: 'Invalid avatar URL.' });
          }
        }
        if (ctx.path === '/update-user') {
          const attempted = PROTECTED_FIELDS.filter((f) => f in body);
          if (attempted.length > 0) {
            throw new APIError('FORBIDDEN', {
              message: `You cannot modify protected fields: ${attempted.join(', ')}.`,
            });
          }
        }
      }),
    },
    plugins: [
      bearer(),
      jwt({
        jwt: {
          issuer: env.BETTER_AUTH_URL,
          audience: env.CLIENT_URL,
          expirationTime: '7d',
          definePayload: ({ user }) => {
            const u = user as Record<string, unknown>;
            return {
              sub: user.id,
              id: user.id,
              email: user.email,
              name: user.name,
              role: (u.role as string) || 'donor',
              status: (u.status as string) || 'active',
            };
          },
        },
      }),
    ],
  });
}

export function initAuth(db: Db, client: MongoClient): AuthInstance {
  if (!authInstance) {
    authInstance = createAuthInstance(db, client);
  }
  return authInstance;
}

export function getAuth(): AuthInstance {
  if (!authInstance) {
    throw new Error('BetterAuth not initialized. Call initAuth() first.');
  }
  return authInstance;
}
