import type { Application } from 'express';
import { connectDatabase } from '../src/config/db.js';
import { initAuth } from '../src/modules/auth/auth.js';
import { createApp } from '../src/app.js';

let cachedApp: Application | null = null;

export default async function handler(req: unknown, res: unknown) {
  if (!cachedApp) {
    const { db, client } = await connectDatabase();
    initAuth(db, client);
    cachedApp = createApp();
  }
  return (cachedApp as unknown as (a: unknown, b: unknown) => void)(req, res);
}
