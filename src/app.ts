import express, { Application, NextFunction, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { createRateLimiter } from './utils/security.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { userRoutes } from './modules/users/user.routes.js';
import { requestRoutes } from './modules/requests/request.routes.js';
import { fundingRoutes } from './modules/funding/funding.routes.js';
import { analyticsRoutes } from './modules/analytics/analytics.routes.js';
import { contactRoutes } from './modules/contact/contact.routes.js';
import { aiRoutes } from './modules/ai/ai.routes.js';
import { uploadRoutes } from './modules/upload/upload.routes.js';
import { globalErrorHandler, notFoundHandler } from './middlewares/error.middleware.js';

export function createApp(): Application {
  const app: Application = express();

  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || env.CLIENT_ORIGINS.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    }),
  );

  app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
  app.use(cookieParser());

  // BetterAuth MUST be mounted before express.json()
  app.use('/api/auth', createAuthRouter());

  app.use(express.json({ limit: '4mb' }));
  app.use(express.urlencoded({ extended: true, limit: '4mb' }));

  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.body === undefined || req.body === null) req.body = {};
    next();
  });

  const aiLimiter = createRateLimiter({ windowMs: 60_000, max: 20 });
  app.use('/api/ai/chat', (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'POST' && aiLimiter(req.ip || 'unknown')) {
      return res.status(429).json({
        success: false,
        message: 'Too many chat requests. Please wait a minute and try again.',
      });
    }
    next();
  });

  app.get('/', (_req: Request, res: Response) => {
    res.json({ success: true, service: 'VitalDrop API', version: '1.0.0', health: '/api/health' });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      success: true,
      service: 'VitalDrop API',
      status: 'healthy',
      dbConnected: mongoose.connection.readyState === 1,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/users', userRoutes);
  app.use('/api/requests', requestRoutes);
  app.use('/api/funding', fundingRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/contact', contactRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/upload', uploadRoutes);

  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  return app;
}
