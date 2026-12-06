import { Router } from 'express';
import { run, get } from '../db.js';
import { requireProfile } from '../auth.js';
import { vapid, isPushEndpoint, sendToUser } from '../push.js';
import { bad, rateLimit } from '../util.js';

export const router = Router();
router.use(requireProfile);

router.get('/key', (req, res) => res.json({ publicKey: vapid.publicKey }));

router.post('/subscribe', (req, res) => {
  const sub = req.body.subscription;
  if (!sub || !isPushEndpoint(sub.endpoint) || typeof sub.keys?.p256dh !== 'string' || typeof sub.keys?.auth !== 'string' || JSON.stringify(sub).length > 2000) {
    throw bad("This browser's notification service is not supported.");
  }
  const clean = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } };
  run('INSERT INTO push_subscriptions (endpoint, user_id, subscription) VALUES (?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, subscription = excluded.subscription',
    sub.endpoint, req.user.id, JSON.stringify(clean));
  const extra = get('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?', req.user.id).n - 8;
  if (extra > 0) run('DELETE FROM push_subscriptions WHERE endpoint IN (SELECT endpoint FROM push_subscriptions WHERE user_id = ? ORDER BY rowid LIMIT ?)', req.user.id, extra);
  res.json({ ok: true });
});

router.post('/unsubscribe', (req, res) => {
  run('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?', String(req.body.endpoint || ''), req.user.id);
  res.json({ ok: true });
});

router.post('/test', rateLimit({ max: 5, windowMs: 60_000, key: (req) => req.user.id }), async (req, res) => {
  const sent = await sendToUser(req.user.id, { title: 'Reminders are working', body: "I'll nudge you when it's time to study.", url: '/#/today', tag: 'test' });
  if (!sent) throw bad('No device received it. Turn notifications on for this device and try again.');
  res.json({ sent });
});
