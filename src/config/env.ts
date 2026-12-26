import 'dotenv/config';

const stripTrailingSlash = (url: string): string => url.replace(/\/+$/, '');

const parseOrigins = (...rawValues: Array<string | undefined>): string[] => {
  const origins = rawValues
    .flatMap((raw) => (raw ? raw.split(',') : []))
    .map((s) => stripTrailingSlash(s.trim()))
    .filter(Boolean);
  return origins.length > 0 ? Array.from(new Set(origins)) : ['http://localhost:3001'];
};

function resolveAuthSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (secret && secret.length >= 32) return secret;
  if ((process.env.NODE_ENV || 'development') === 'production') {
    throw new Error('BETTER_AUTH_SECRET must be set (min 32 characters) in production.');
  }
  return secret || 'vitaldrop-dev-secret-change-in-production-32chars';
}

const primaryClientUrl = parseOrigins(process.env.CLIENT_URL)[0] || 'http://localhost:3001';
const serverUrl = stripTrailingSlash((process.env.SERVER_URL || 'http://localhost:5001').trim());

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number(process.env.PORT || 5001),
  SERVER_URL: serverUrl,
  CLIENT_URL: primaryClientUrl,
  CLIENT_ORIGINS: parseOrigins(process.env.CLIENT_URL, process.env.CLIENT_ORIGINS),

  MONGODB_URI: process.env.MONGODB_URI || '',
  MONGODB_DB_NAME: process.env.MONGODB_DB_NAME || 'vitaldrop',

  BETTER_AUTH_SECRET: resolveAuthSecret(),
  BETTER_AUTH_URL: stripTrailingSlash((process.env.BETTER_AUTH_URL || serverUrl).trim()),

  IMGBB_API_KEY: process.env.IMGBB_API_KEY || '',

  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  GEMINI_MODEL: process.env.GEMINI_MODEL || 'gemini-2.5-flash',

  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || '',

  SSLCZ_STORE_ID: process.env.SSLCZ_STORE_ID || '',
  SSLCZ_STORE_PASSWD: process.env.SSLCZ_STORE_PASSWD || '',
  SSLCZ_IS_LIVE: process.env.SSLCZ_IS_LIVE === 'true',
  SSLCZ_DEMO_MODE: process.env.SSLCZ_DEMO_MODE !== 'false',
};
