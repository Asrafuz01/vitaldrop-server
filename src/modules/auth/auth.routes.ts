import { Router } from 'express';
import { toNodeHandler } from 'better-auth/node';
import { getAuth } from './auth.js';

export function createAuthRouter(): Router {
  const router = Router();
  const handler = toNodeHandler(getAuth());
  router.all('/*splat', (req, res) => handler(req, res));
  return router;
}
