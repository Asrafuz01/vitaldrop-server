import { NextFunction, Request, Response } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { importJWK, jwtVerify, type JWK } from 'jose';
import mongoose from 'mongoose';
import { getMongoDb } from '../config/db.js';
import { env } from '../config/env.js';
import { getAuth } from '../modules/auth/auth.js';
import { IUser, UserModel, UserRole } from '../modules/users/user.model.js';
import { AppError } from '../utils/appError.js';

declare global {
  namespace Express {
    interface Request {
      user?: IUser;
    }
  }
}

const JWKS_TTL_MS = 5 * 60 * 1000;
const USER_CACHE_TTL_MS = 6 * 1000;

let cachedKeys: { keys: Awaited<ReturnType<typeof importJWK>>[]; expiresAt: number } = {
  keys: [],
  expiresAt: 0,
};

const userCache = new Map<string, { user: IUser; expiresAt: number }>();

export function invalidateUserCache(userId?: string) {
  if (!userId) {
    userCache.clear();
    return;
  }
  userCache.delete(userId);
}

async function getJwkKeys(force = false) {
  if (!force && cachedKeys.keys.length > 0 && cachedKeys.expiresAt > Date.now()) {
    return cachedKeys.keys;
  }
  const db = getMongoDb();
  const docs = await db.collection('jwks').find({}).sort({ createdAt: -1 }).limit(5).toArray();
  const imported: Awaited<ReturnType<typeof importJWK>>[] = [];
  for (const doc of docs) {
    if (!doc.publicKey) continue;
    try {
      const jwk = (typeof doc.publicKey === 'string' ? JSON.parse(doc.publicKey) : doc.publicKey) as JWK;
      imported.push(await importJWK(jwk, jwk.alg || 'EdDSA'));
    } catch {
      // skip invalid key
    }
  }
  cachedKeys = { keys: imported, expiresAt: Date.now() + JWKS_TTL_MS };
  return imported;
}

async function verifyJwt(token: string): Promise<string | null> {
  try {
    const attempt = async (keys: Awaited<ReturnType<typeof importJWK>>[]) => {
      for (const key of keys) {
        try {
          const { payload } = await jwtVerify(token, key, {
            issuer: env.BETTER_AUTH_URL,
            audience: env.CLIENT_URL,
          });
          const id = (payload.sub || payload.id) as string | undefined;
          if (id) return id;
        } catch {
          // try next key
        }
      }
      return null;
    };
    const first = await attempt(await getJwkKeys(false));
    if (first) return first;
    return await attempt(await getJwkKeys(true));
  } catch {
    return null;
  }
}

async function loadUser(userId: string | null): Promise<IUser | null> {
  if (!userId) return null;
  const cached = userCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) return cached.user;

  const query = mongoose.Types.ObjectId.isValid(userId)
    ? { _id: new mongoose.Types.ObjectId(userId) }
    : { email: userId };
  const user = await UserModel.findOne(query);
  if (user) userCache.set(userId, { user, expiresAt: Date.now() + USER_CACHE_TTL_MS });
  return user;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    let userId: string | null = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token && token.split('.').length === 3) {
        userId = await verifyJwt(token);
      }
    }

    if (!userId) {
      try {
        const session = await getAuth().api.getSession({ headers: fromNodeHeaders(req.headers) });
        if (session?.user?.id) userId = session.user.id;
      } catch {
        // ignore missing session
      }
    }

    const user = await loadUser(userId);
    if (!user) return next(new AppError(401, 'Authentication required. Please log in.'));
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireActiveUser(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(new AppError(401, 'Authentication required.'));
  if (req.user.status === 'blocked') {
    return next(
      new AppError(403, 'Your account is blocked. Blocked users cannot create or manage requests.'),
    );
  }
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new AppError(401, 'Authentication required.'));
    if (!roles.includes(req.user.role)) {
      return next(new AppError(403, 'Forbidden: You do not have permission for this action.'));
    }
    next();
  };
}
