import * as webpush from 'web-push';
import { all, get, run } from './db.js';
import { config } from './config.js';

function keys() {
  if (config.vapidPublic && config.vapidPrivate) return { publicKey: config.vapidPublic, privateKey: config.vapidPrivate };
  // Generated once and kept in the database, so subscriptions survive restarts.
  const saved = get("SELECT value FROM settings WHERE key = 'vapid'");
  if (saved) return JSON.parse(saved.value);
  const made = webpush.generateVAPIDKeys();
  run("INSERT INTO settings (key, value) VALUES ('vapid', ?)", JSON.stringify(made));
  return made;
}
export const vapid = keys();
webpush.setVapidDetails(`mailto:${config.contactEmail}`, vapid.publicKey, vapid.privateKey);

// The server sends requests to these addresses, so only real browser push services are accepted.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
export function isPushEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.port && !url.username && PUSH_HOSTS.some((re) => re.test(url.hostname));
  } catch {
    return false;
  }
}

/** Returns how many devices accepted the message. */
export async function sendToUser(userId, payload) {
  const subs = all('SELECT endpoint, subscription FROM push_subscriptions WHERE user_id = ?', userId);
  const results = await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification(JSON.parse(s.subscription), JSON.stringify(payload), { TTL: 3600, timeout: 10_000 });
      return 1;
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) run('DELETE FROM push_subscriptions WHERE endpoint = ?', s.endpoint);
      else console.error('Push failed:', err.statusCode || err.message);
      return 0;
    }
  }));
  return results.reduce((a, b) => a + b, 0);
}
