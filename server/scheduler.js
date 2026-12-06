// Checks every minute for reminders that are due. Runs on the server, so it works with the site closed.
import { all, get, run } from './db.js';
import { loadUser } from './auth.js';
import { refreshPlan } from './planner.js';
import { sendToUser } from './push.js';
import { reportDue, createReport } from './reports.js';
import { localNow, toMin, toTime } from './util.js';

const WINDOW = 10; // minutes a reminder may be late, e.g. after a restart
const PENDING_AFTER = 45;

/** Pure rule list: which reminders are due for this student right now? */
export function dueNotifications(prefs, tasks, now) {
  if (!prefs?.enabled) return [];
  const due = (minute) => now.minutes >= minute && now.minutes < minute + WINDOW;
  const out = [];
  const open = tasks.filter((t) => t.status === 'pending');
  // Only ever remind about the next task, never a pile of them.
  for (const t of open) {
    const start = toMin(t.reminder_time || t.start_time);
    if (prefs.upcoming && due(start - prefs.lead_minutes)) {
      out.push({ key: `soon:${now.date}:${t.topic_id}:${toTime(start)}`, title: 'Study session coming up', body: `${t.subject}: ${t.topic} starts at ${toTime(start)}.` });
    }
    if (prefs.session && due(start)) {
      const verb = t.kind === 'revise' ? 'revise' : t.kind === 'practice' ? 'practise' : 'understand';
      out.push({ key: `start:${now.date}:${t.topic_id}:${toTime(start)}`, title: `Time to study ${t.subject}`, body: `Hey! It's time to study ${t.subject}. Your task today is to ${verb} ${t.topic}. Let's improve your score!` });
    }
  }
  const first = open[0];
  if (prefs.pending && first && due(toMin(first.reminder_time || first.start_time) + PENDING_AFTER)) {
    out.push({ key: `pending:${now.date}:${first.topic_id}`, title: 'Your task is waiting', body: `${first.subject}: ${first.topic} is still open. Even a short session counts.` });
  }
  const revisions = open.filter((t) => t.kind === 'revise');
  if (prefs.revision && revisions.length && due(toMin(prefs.revision_time))) {
    out.push({ key: `revision:${now.date}`, title: 'Revision reminder', body: `A quick revision of ${revisions[0].topic} will help it stick.` });
  }
  if (prefs.goal && open.length && due(toMin(prefs.goal_time))) {
    const minutes = tasks.reduce((n, t) => n + t.minutes, 0);
    out.push({ key: `goal:${now.date}`, title: "Today's study goal", body: `About ${minutes} minutes today, one task at a time. First up: ${open[0].subject}.` });
  }
  return out;
}

let running = false;
export async function tick() {
  if (running) return;
  running = true;
  try {
    const subscribed = all('SELECT DISTINCT user_id FROM push_subscriptions');
    for (const { user_id: id } of subscribed) {
      try {
        const user = loadUser(id);
        if (!user?.profile?.notifications?.enabled) continue;
        refreshPlan(user);
        const now = localNow(user.profile.timezone);
        const tasks = all(
          `SELECT t.*, p.subject, p.name AS topic FROM tasks t JOIN topics p ON p.id = t.topic_id
           WHERE t.user_id = ? AND t.date = ? AND t.status IN ('pending','active','checking') ORDER BY t.start_time`, id, now.date);
        for (const n of dueNotifications(user.profile.notifications, tasks, now)) {
          if (get('SELECT 1 AS x FROM sent_notifications WHERE user_id = ? AND key = ?', id, n.key)) continue;
          run('INSERT INTO sent_notifications (user_id, key, sent_at) VALUES (?, ?, ?)', id, n.key, Date.now());
          await sendToUser(id, { title: n.title, body: n.body, url: '/#/today', tag: n.key });
        }
      } catch (err) {
        console.error(`Reminders failed for student ${id}:`, err.message);
      }
    }
    run('DELETE FROM sent_notifications WHERE sent_at < ?', Date.now() - 3 * 864e5);
  } finally {
    running = false;
  }
}

/** Creates any weekly reports that are due, even if the student has not visited. */
export async function weeklyTick() {
  for (const { id } of all('SELECT id FROM users WHERE profile IS NOT NULL')) {
    const user = loadUser(id);
    if (user && reportDue(user)) await createReport(user).catch((e) => console.error('Weekly report failed:', e.message));
  }
}

export function startScheduler() {
  setInterval(() => tick().catch(console.error), 60_000).unref();
  setInterval(() => weeklyTick().catch(console.error), 3 * 3600_000).unref();
  tick().catch(console.error);
}
