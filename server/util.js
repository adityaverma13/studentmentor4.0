export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const bad = (msg) => new HttpError(400, msg);

export function str(value, label, { max = 200, min = 1, optional = false } = {}) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s && optional) return '';
  if (s.length < min) throw bad(min > 1 ? `${label} needs at least ${min} characters.` : `${label} is required.`);
  if (s.length > max) throw bad(`${label} is too long (maximum ${max} characters).`);
  return s;
}
export function num(value, label, { min, max }) {
  const n = Number(value);
  if (value === '' || value === null || !Number.isFinite(n) || n < min || n > max) {
    throw bad(`${label} must be a number from ${min} to ${max}.`);
  }
  return n;
}
export function isDate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) &&
    new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
}
export const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** Current date and time as the student sees it. */
export function localNow(timeZone, at = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(at).map((p) => [p.type, p.value]),
  );
  const time = `${parts.hour}:${parts.minute}`;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time, minutes: toMin(time) };
}
export const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const toTime = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
export const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const parse = (json, fallback = null) => (json ? JSON.parse(json) : fallback);

/** Small in-memory sliding-window rate limiter. */
export function rateLimit({ max, windowMs, key = (req) => req.ip }) {
  const hits = new Map();
  setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [k, v] of hits) if (v.at(-1) < cutoff) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const k = key(req);
    const now = Date.now();
    const list = (hits.get(k) || []).filter((t) => t > now - windowMs);
    if (list.length >= max) return next(new HttpError(429, 'Too many attempts. Please wait a few minutes and try again.'));
    list.push(now);
    hits.set(k, list);
    next();
  };
}

/** Serialises slow work per student, so double clicks never create duplicates. */
const busy = new Set();
export async function once(key, fn) {
  if (busy.has(key)) throw new HttpError(409, 'This is already in progress. Give it a moment.');
  busy.add(key);
  try {
    return await fn();
  } finally {
    busy.delete(key);
  }
}
