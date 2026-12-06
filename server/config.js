import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;

export const config = {
  port: Number(env.PORT) || 3000,
  production: env.NODE_ENV === 'production',
  dataDir: env.DATA_DIR || path.join(ROOT, 'data'),
  // Public address of the site, e.g. https://example.com (used for the same-origin check).
  appUrl: (env.APP_URL || '').replace(/\/$/, ''),
  // Number of reverse proxies in front of the app (1 on Render, Railway, nginx).
  trustProxy: Number(env.TRUST_PROXY ?? (env.NODE_ENV === 'production' ? 1 : 0)),
  // Which AI service to use: 'anthropic' or 'gemini'. Left empty, it is chosen from whichever key is set.
  aiProvider: (env.AI_PROVIDER || '').toLowerCase(),
  aiKey: env.ANTHROPIC_API_KEY || '',
  aiBaseUrl: env.ANTHROPIC_BASE_URL || undefined,
  geminiKey: env.GEMINI_API_KEY || '',
  geminiBaseUrl: (env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, ''),
  aiModel: env.AI_MODEL || '',
  aiDailyLimit: Number(env.AI_DAILY_LIMIT) || 60,
  aiGlobalDailyLimit: Number(env.AI_GLOBAL_DAILY_LIMIT) || 2000,
  vapidPublic: env.VAPID_PUBLIC_KEY || '',
  vapidPrivate: env.VAPID_PRIVATE_KEY || '',
  contactEmail: env.CONTACT_EMAIL || 'admin@example.com',
  cronSecret: env.CRON_SECRET || '',
};
