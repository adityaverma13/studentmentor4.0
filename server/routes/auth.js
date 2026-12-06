import { Router } from 'express';
import { get, all, run } from '../db.js';
import {
  hashSecret, verifySecret, newRecoveryCode, normaliseCode, startSession, endSession, requireUser, loadUser,
} from '../auth.js';
import { HttpError, bad, str, rateLimit, parse } from '../util.js';

export const router = Router();

const slow = rateLimit({ max: 40, windowMs: 15 * 60_000 }); // students often share a school network
// Also limit guesses against any single account, whatever address they come from.
const perAccount = rateLimit({ max: 10, windowMs: 15 * 60_000, key: (req) => String(req.body?.email || '').toLowerCase() });
const DUMMY_HASH = await hashSecret('not-a-real-password');

function email(value) {
  const e = str(value, 'Email', { max: 200 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw bad('Enter a valid email address.');
  return e;
}
function newPassword(value) {
  if (typeof value !== 'string' || value.length < 8) throw bad('Use a password with at least 8 characters.');
  if (value.length > 128) throw bad('Passwords can be at most 128 characters.');
  return value;
}

router.post('/signup', slow, async (req, res) => {
  const name = str(req.body.name, 'Name', { max: 60 });
  const address = email(req.body.email);
  const password = newPassword(req.body.password);
  if (req.body.consent !== true) throw bad('Please tick the consent box to create an account.');
  const recoveryCode = newRecoveryCode();
  const [passwordHash, recoveryHash] = await Promise.all([hashSecret(password), hashSecret(normaliseCode(recoveryCode))]);
  let id;
  try {
    id = Number(run(
      'INSERT INTO users (email, name, password_hash, recovery_hash, created_at) VALUES (?, ?, ?, ?, ?)',
      address, name, passwordHash, recoveryHash, new Date().toISOString(),
    ).lastInsertRowid);
  } catch (err) {
    if (/UNIQUE/.test(err.message)) throw new HttpError(409, 'An account with this email already exists. Try signing in.');
    throw err;
  }
  startSession(res, id);
  res.status(201).json({ user: loadUser(id), recoveryCode });
});

router.post('/login', slow, perAccount, async (req, res) => {
  const address = email(req.body.email);
  const row = get('SELECT id, password_hash FROM users WHERE email = ?', address);
  const ok = await verifySecret(String(req.body.password || '').slice(0, 128), row?.password_hash || DUMMY_HASH);
  if (!row || !ok) throw new HttpError(401, 'That email and password do not match.');
  startSession(res, row.id);
  res.json({ user: loadUser(row.id) });
});

router.post('/reset-password', slow, perAccount, async (req, res) => {
  const address = email(req.body.email);
  const password = newPassword(req.body.password);
  const row = get('SELECT id, recovery_hash FROM users WHERE email = ?', address);
  const ok = await verifySecret(normaliseCode(req.body.recoveryCode), row?.recovery_hash || DUMMY_HASH);
  if (!row || !ok) throw new HttpError(401, 'That email and recovery code do not match.');
  const recoveryCode = newRecoveryCode();
  run('UPDATE users SET password_hash = ?, recovery_hash = ? WHERE id = ?',
    await hashSecret(password), await hashSecret(normaliseCode(recoveryCode)), row.id);
  run('DELETE FROM sessions WHERE user_id = ?', row.id);
  run('DELETE FROM push_subscriptions WHERE user_id = ?', row.id);
  startSession(res, row.id);
  res.json({ user: loadUser(row.id), recoveryCode });
});

router.post('/logout', (req, res) => {
  endSession(req, res);
  res.json({ ok: true });
});

async function confirmPassword(userId, password) {
  const row = get('SELECT password_hash FROM users WHERE id = ?', userId);
  if (!(await verifySecret(String(password || '').slice(0, 128), row.password_hash))) {
    throw new HttpError(403, 'Your current password is not correct.');
  }
}

router.post('/change-password', slow, requireUser, async (req, res) => {
  await confirmPassword(req.user.id, req.body.current);
  run('UPDATE users SET password_hash = ? WHERE id = ?', await hashSecret(newPassword(req.body.password)), req.user.id);
  run('DELETE FROM sessions WHERE user_id = ?', req.user.id);
  startSession(res, req.user.id);
  res.json({ ok: true });
});

router.post('/delete-account', slow, requireUser, async (req, res) => {
  await confirmPassword(req.user.id, req.body.password);
  run('DELETE FROM ai_usage WHERE user_id = ?', req.user.id);
  run('DELETE FROM users WHERE id = ?', req.user.id); // cascades to every record
  endSession(req, res);
  res.json({ ok: true });
});

router.get('/export', requireUser, (req, res) => {
  const id = req.user.id;
  const rows = (table) => all(`SELECT * FROM ${table} WHERE user_id = ?`, id);
  res.attachment('my-studymentor-data.json').json({
    account: req.user,
    exams: rows('exams').map((e) => ({ ...e, marks: parse(e.marks) })),
    interview: rows('interviews'),
    syllabus: rows('syllabi'),
    topics: rows('topics'),
    tasks: rows('tasks').map(({ quiz, ...t }) => t),
    tutorMessages: rows('messages'),
    weeklyReports: rows('reports'),
  });
});
