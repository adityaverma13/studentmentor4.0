import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { get, run } from './db.js';
import { config } from './config.js';
import { HttpError, parse } from './util.js';

const scrypt = promisify(crypto.scrypt);
const SESSION_DAYS = 30;
const COOKIE = 'sm_session';

export async function hashSecret(secret) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(secret, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}
export async function verifySecret(secret, stored) {
  const [salt, hash] = stored.split(':');
  const key = await scrypt(secret, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(key, Buffer.from(hash, 'hex'));
}
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function newRecoveryCode() {
  return crypto.randomBytes(10).toString('hex').toUpperCase().match(/.{5}/g).join('-');
}
export const normaliseCode = (c) => String(c || '').toUpperCase().replace(/[^0-9A-F]/g, '');

const cookieOptions = () => ({ httpOnly: true, sameSite: 'lax', secure: config.production, path: '/' });

export function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const maxAge = SESSION_DAYS * 864e5;
  run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
  run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha(token), userId, Date.now() + maxAge);
  res.cookie(COOKIE, token, { ...cookieOptions(), maxAge });
}
const readToken = (req) => (req.headers.cookie || '').match(new RegExp(`(?:^|; )${COOKIE}=([^;]+)`))?.[1];

export function endSession(req, res) {
  const token = readToken(req);
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', sha(token));
  res.clearCookie(COOKIE, cookieOptions());
}

export function loadUser(id) {
  const user = get('SELECT id, email, name, profile, created_at FROM users WHERE id = ?', id);
  return user && { ...user, profile: parse(user.profile) };
}

export function requireUser(req, res, next) {
  const token = readToken(req);
  const row = token && get('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?', sha(token), Date.now());
  if (!row) return next(new HttpError(401, 'Please sign in to continue.'));
  req.user = loadUser(row.user_id);
  next();
}

export function requireProfile(req, res, next) {
  if (!req.user.profile) return next(new HttpError(409, 'Finish setting up your profile first.', 'needs_onboarding'));
  next();
}
