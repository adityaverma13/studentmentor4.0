import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { config, ROOT } from './config.js';
import { requireUser } from './auth.js';
import { aiReady } from './ai.js';
import { HttpError, rateLimit } from './util.js';
import { tick, weeklyTick } from './scheduler.js';
import { router as auth } from './routes/auth.js';
import { router as profile } from './routes/profile.js';
import { router as marks } from './routes/marks.js';
import { router as interview } from './routes/interview.js';
import { router as syllabus } from './routes/syllabus.js';
import { router as tasks } from './routes/tasks.js';
import { router as progress } from './routes/progress.js';
import { router as tutor } from './routes/tutor.js';
import { router as notifications } from './routes/notifications.js';
import { dashboard } from './routes/dashboard.js';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);

app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  if (config.production) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});

app.get('/healthz', (req, res) => res.json({ ok: true }));

const api = express.Router();
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
api.use(rateLimit({ max: 300, windowMs: 60_000 }));

/** Optional wake-up call for hosts that pause idle servers. */
api.post('/cron/tick', async (req, res) => {
  const given = Buffer.from(String(req.headers['x-cron-secret'] || ''));
  const wanted = Buffer.from(config.cronSecret);
  if (!wanted.length || given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) throw new HttpError(404, 'Not found');
  await tick();
  weeklyTick().catch(console.error);
  res.json({ ok: true });
});

// Blocks other websites from making changes with a student's session.
api.use((req, res, next) => {
  if (['GET', 'HEAD'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'studymentor') return next(new HttpError(403, 'Request blocked.'));
  const origin = req.get('Origin');
  const expected = config.appUrl || `${req.protocol}://${req.get('host')}`;
  if (origin && origin !== expected) return next(new HttpError(403, 'Request blocked. Check that APP_URL matches your site address.'));
  next();
});
api.use(express.json({ limit: '100kb' }));
api.use((req, res, next) => {
  req.body ||= {};
  next();
});

api.get('/status', (req, res) => res.json({ ai: aiReady() }));
api.use('/auth', auth);
api.use(requireUser);
api.get('/me', (req, res) => res.json({ user: req.user, ai: aiReady() }));
api.use('/profile', profile);
api.get('/dashboard', dashboard);
api.use('/marks', marks);
api.use('/interview', interview);
api.use('/syllabus', syllabus);
api.use('/progress', progress);
api.use('/tutor', tutor);
api.use('/notifications', notifications);
api.use('/', tasks);
api.use((req, res, next) => next(new HttpError(404, 'Not found')));
app.use('/api', api);

app.use(express.static(path.join(ROOT, 'public'), {
  setHeaders: (res, file) => res.set('Cache-Control', file.endsWith('.woff2') ? 'public, max-age=31536000' : 'no-cache'),
}));
app.use((req, res) => res.status(404).type('text').send('Page not found'));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Each file must be under 8 MB.' : 'Too many files. Upload fewer at a time.' });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err.status && err.status < 500) return res.status(err.status).json({ error: 'That request could not be read.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});
