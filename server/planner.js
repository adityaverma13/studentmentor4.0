// The timetable is built by predictable rules from the AI's topic list and the student's results.
import { all, get, run, tx } from './db.js';
import { analyseExams, subjectKey } from './analysis.js';
import { localNow, addDays, daysBetween, weekday, toMin, toTime, clamp, parse } from './util.js';

export const HORIZON_DAYS = 14;
const BREAK_MIN = 15;

export const loadExams = (userId) =>
  all('SELECT * FROM exams WHERE user_id = ?', userId).map((e) => ({ ...e, marks: parse(e.marks) }));

export function loadTopics(userId) {
  return all('SELECT * FROM topics WHERE user_id = ? AND archived = 0 ORDER BY sort_order, id', userId)
    .map((t) => ({ ...t, info: parse(t.info) }));
}

/** Scores each topic from importance, past-paper evidence, marks, understanding and time left. */
export function scoreTopics(user, topics, today) {
  const marks = new Map(analyseExams(loadExams(user.id)).subjects.map((s) => [subjectKey(s.subject), s]));
  const interview = parse(get('SELECT summary FROM interviews WHERE user_id = ?', user.id)?.summary);
  const hardest = new Set((interview?.focus_subjects || []).map(subjectKey));
  const daysLeft = user.profile.exam_date ? daysBetween(today, user.profile.exam_date) : 90;

  return topics.map((t) => {
    const m = marks.get(subjectKey(t.subject));
    let score = t.importance * 12;
    if (t.info.evidence === 'past_papers') score += 12;
    if (m) score += (100 - m.latest.pct) * 0.45 + (m.declining ? 8 : 0);
    if (m?.weakTopics.some((w) => t.name.toLowerCase().includes(w.toLowerCase()))) score += 15;
    if (hardest.has(subjectKey(t.subject))) score += 8;
    score += t.mastery === null ? 15 : (100 - t.mastery) * 0.35;
    if (t.info.fundamental) score += 10;
    if (daysLeft <= 14) score += t.importance * 5 + (t.info.quick_revision ? 10 : 0);
    score += t.boost;
    return { ...t, score: Math.round(score) };
  });
}

export const priorityLabels = (scored) => {
  const sorted = [...scored].sort((a, b) => b.score - a.score);
  const n = sorted.length;
  const labels = new Map(sorted.map((t, i) => [t.id, i < n / 3 ? 'High' : i < (2 * n) / 3 ? 'Medium' : 'Lower']));
  return scored.map((t) => ({ ...t, priority: labels.get(t.id) }));
};

/** Free study windows (in minutes after midnight) for one day. */
export function freeWindows(profile, date, fromMinute = 0) {
  const wake = toMin(profile.wake_time);
  let sleep = toMin(profile.sleep_time);
  if (sleep <= wake) sleep = 24 * 60; // bedtime after midnight: stop planning at midnight
  const preferred = clamp(toMin(profile.study_time), wake, sleep);
  let busy = [];
  if (profile.school_days.includes(weekday(date)) && profile.school_start && profile.school_end) {
    busy = [[toMin(profile.school_start), toMin(profile.school_end)]];
  }
  const subtract = (windows) => busy.reduce((ws, [a, b]) => ws.flatMap(([s, e]) => {
    if (b <= s || a >= e) return [[s, e]];
    return [[s, Math.min(a, e)], [Math.max(b, s), e]].filter(([x, y]) => y > x);
  }), windows);
  // Preferred time first, then earlier free time only if the day still has budget left.
  return [...subtract([[Math.max(preferred, fromMinute), sleep]]), ...subtract([[Math.max(wake, fromMinute), preferred]])]
    .filter(([s, e]) => e - s >= 20);
}

function pickNext(queue, lastSubject) {
  if (!queue.length) return null;
  const i = queue.findIndex((q) => q.topic.subject !== lastSubject && q.score >= queue[0].score - 30);
  return queue.splice(Math.max(i, 0), 1)[0];
}

/**
 * Rebuilds every task that has not been started. Finished work is never changed.
 * Past tasks that were not done are marked missed, and their topics return to the queue.
 */
export function rebuildPlan(user, now = new Date()) {
  if (!user.profile) return;
  const today = localNow(user.profile.timezone, now);
  tx(() => {
    run("UPDATE tasks SET status = 'missed' WHERE user_id = ? AND status = 'pending' AND date < ?", user.id, today.date);
    const custom = new Map(
      all("SELECT topic_id, date, reminder_time FROM tasks WHERE user_id = ? AND status = 'pending' AND reminder_time IS NOT NULL", user.id)
        .map((r) => [`${r.topic_id}|${r.date}`, r.reminder_time]),
    );
    run("DELETE FROM tasks WHERE user_id = ? AND status = 'pending'", user.id);

    const topics = scoreTopics(user, loadTopics(user.id), today.date);
    if (!topics.length) return;
    const examDate = user.profile.exam_date;
    if (examDate && examDate < today.date) return;

    const open = all("SELECT topic_id FROM tasks WHERE user_id = ? AND status IN ('active', 'checking')", user.id);
    const openIds = new Set(open.map((r) => r.topic_id));

    // Learning queue: highest score first, but a subject's fundamentals come before its other topics.
    const queue = topics.filter((t) => t.status !== 'done' && !openIds.has(t.id))
      .map((t) => ({ topic: t, kind: t.next_kind, score: t.score + (t.status === 'learning' ? 60 : 0) + (t.info.fundamental ? 15 : 0) }))
      .sort((a, b) => b.score - a.score || a.topic.sort_order - b.topic.sort_order);
    const revisions = topics.filter((t) => t.status === 'done' && !openIds.has(t.id))
      .map((t) => ({ topic: t, kind: 'revise', score: t.score, due: t.review_due || today.date }));

    let lastSubject = '';
    const lastDay = examDate ? addDays(examDate, -1) : addDays(today.date, HORIZON_DAYS - 1);
    const finalDay = [lastDay, addDays(today.date, HORIZON_DAYS - 1)].sort()[0];
    // On the day of the exam itself, or the day before, there is still today to plan.
    const end = finalDay < today.date ? today.date : finalDay;
    const planned = new Set();

    for (let date = today.date; date <= end; date = addDays(date, 1)) {
      if (!user.profile.study_days.includes(weekday(date))) continue;
      const spent = get(
        "SELECT COALESCE(SUM(minutes), 0) AS m FROM tasks WHERE user_id = ? AND (completed_date = ? OR (date = ? AND status IN ('active','checking')))",
        user.id, date, date,
      ).m;
      let budget = Math.round(user.profile.daily_hours * 60) - spent;
      const windows = freeWindows(user.profile, date, date === today.date ? Math.ceil(today.minutes / 5) * 5 : 0);
      const finalStretch = examDate && daysBetween(date, examDate) <= 3;
      const usedToday = new Set();

      for (const [start, stop] of windows) {
        let cursor = start;
        while (budget >= 20 && stop - cursor >= 20) {
          const dueIndex = revisions.findIndex((r) => r.due <= date && !usedToday.has(r.topic.id));
          let item = null;
          if (dueIndex >= 0) item = revisions.splice(dueIndex, 1)[0];
          else item = pickNext(queue, lastSubject);
          if (!item && finalStretch) {
            const best = topics.filter((t) => planned.has(t.id) && !usedToday.has(t.id)).sort((a, b) => b.score - a.score)[0];
            if (best) item = { topic: best, kind: 'revise', score: best.score };
          }
          if (!item) break;
          const wanted = item.kind === 'revise' ? 25 : clamp(item.topic.minutes, 25, 45);
          const minutes = Math.min(wanted, budget, stop - cursor);
          const startTime = toTime(cursor);
          run(
            'INSERT INTO tasks (user_id, topic_id, date, start_time, minutes, kind, reminder_time) VALUES (?, ?, ?, ?, ?, ?, ?)',
            user.id, item.topic.id, date, startTime, minutes, item.kind, custom.get(`${item.topic.id}|${date}`) || null,
          );
          usedToday.add(item.topic.id);
          // A short recap a few days after first learning a topic.
          if (item.kind === 'learn' && !planned.has(item.topic.id)) {
            revisions.push({ topic: item.topic, kind: 'revise', score: item.score, due: addDays(date, 3) });
          }
          planned.add(item.topic.id);
          lastSubject = item.topic.subject;
          budget -= minutes;
          cursor += minutes + BREAK_MIN;
        }
      }
    }
  });
}

/** Called on page loads: moves yesterday's unfinished work forward. */
export function refreshPlan(user) {
  if (!user.profile) return;
  const today = localNow(user.profile.timezone).date;
  const has = (where) => !!get(`SELECT 1 AS x FROM tasks WHERE user_id = ? AND ${where}`, user.id, today);
  const hasTopics = !!get('SELECT 1 AS x FROM topics WHERE user_id = ? AND archived = 0', user.id);
  // Rebuild when work is overdue, or when the rolling plan has run out.
  if (has("status = 'pending' AND date < ?") || (hasTopics && !has("status = 'pending' AND date >= ?"))) rebuildPlan(user);
}
