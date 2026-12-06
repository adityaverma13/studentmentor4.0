import { all, get, run, tx } from './db.js';
import { askJson, aiReady, S, I, A, O } from './ai.js';
import { analyseExams } from './analysis.js';
import { loadExams, loadTopics, rebuildPlan } from './planner.js';
import { localNow, addDays, parse, once } from './util.js';

const unique = (list) => [...new Set(list)];

/** Facts for a date range, all calculated from saved records. */
export function periodStats(userId, from, to) {
  const join = 'FROM tasks t JOIN topics p ON p.id = t.topic_id WHERE t.user_id = ?';
  const done = all(`SELECT t.*, p.subject, p.name AS topic ${join} AND t.status = 'done' AND t.completed_date BETWEEN ? AND ? ORDER BY t.completed_at`, userId, from, to)
    .map((t) => ({ ...t, result: parse(t.result) }));
  const missed = all(`SELECT t.date, p.subject, p.name AS topic, t.topic_id ${join} AND t.status = 'missed' AND t.date BETWEEN ? AND ?`, userId, from, to);
  const minutes = {};
  for (let d = from; d <= to; d = addDays(d, 1)) minutes[d] = 0;
  const bySubject = {};
  for (const t of done) {
    minutes[t.completed_date] += t.actual_minutes || 0;
    const s = (bySubject[t.subject] ||= { subject: t.subject, correct: 0, total: 0, tasks: 0, minutes: 0 });
    s.tasks += 1;
    s.minutes += t.actual_minutes || 0;
    s.correct += t.result?.score || 0;
    s.total += t.result?.total || 0;
  }
  return {
    from, to, done, missed,
    daily: Object.entries(minutes).map(([date, value]) => ({ date, minutes: value })),
    totalMinutes: Object.values(minutes).reduce((a, b) => a + b, 0),
    completion: done.length + missed.length ? Math.round((done.length / (done.length + missed.length)) * 100) : null,
    quiz: done.filter((t) => t.result).map((t) => ({ date: t.completed_date, subject: t.subject, topic: t.topic, percent: t.result.percent })),
    subjects: Object.values(bySubject).map((s) => ({ ...s, quizAverage: s.total ? Math.round((s.correct / s.total) * 100) : null })),
  };
}

/** Subject changes, only where two real exam results exist. */
export function examChanges(userId) {
  const exams = loadExams(userId);
  if (!exams.length) return [];
  return analyseExams(exams).subjects.filter((s) => s.change !== null).map((s) => ({
    subject: s.subject, from: s.history.at(-2).pct, to: s.latest.pct, change: s.change,
    fromExam: s.history.at(-2).exam, toExam: s.latest.exam,
  }));
}

export function reportDue(user) {
  if (!user.profile) return false;
  const today = localNow(user.profile.timezone).date;
  const last = get('SELECT week_end FROM reports WHERE user_id = ? ORDER BY week_end DESC LIMIT 1', user.id)?.week_end;
  const first = get("SELECT MIN(date) AS d FROM tasks WHERE user_id = ? AND status IN ('done','missed')", user.id)?.d;
  if (last) return last <= addDays(today, -7) && !!get("SELECT 1 AS x FROM tasks WHERE user_id = ? AND status IN ('done','missed') AND date > ?", user.id, last);
  return !!first && first <= addDays(today, -6);
}

export function createReport(user) {
  return once(`weekly:${user.id}`, async () => {
    rebuildPlan(user); // marks overdue tasks as missed first
    const today = localNow(user.profile.timezone).date;
    const week = periodStats(user.id, addDays(today, -6), today);
    const topics = loadTopics(user.id);
    const studied = unique(week.done.map((t) => t.topic_id));
    const wellIds = topics.filter((t) => studied.includes(t.id) && t.mastery >= 75).map((t) => t.id);
    const revise = topics.filter((t) => (t.mastery !== null && t.mastery < 70) || week.missed.some((m) => m.topic_id === t.id));
    const changes = examChanges(user.id);
    const data = {
      from: week.from, to: week.to,
      studied: unique(week.done.map((t) => `${t.subject}: ${t.topic}`)),
      tasksCompleted: week.done.length,
      tasksMissed: week.missed.length,
      minutes: week.totalMinutes,
      quizBySubject: week.subjects.map(({ subject, quizAverage }) => ({ subject, quizAverage })),
      improving: changes.filter((c) => c.change > 0),
      attention: unique([
        ...week.subjects.filter((s) => s.quizAverage !== null && s.quizAverage < 70).map((s) => s.subject),
        ...week.missed.map((m) => m.subject),
        ...changes.filter((c) => c.change < 0).map((c) => c.subject),
      ]),
      understood: topics.filter((t) => wellIds.includes(t.id)).map((t) => `${t.subject}: ${t.name}`),
      revision: revise.slice(0, 10).map((t) => `${t.subject}: ${t.name}`),
      summary: '',
      nextWeek: [],
    };
    let focus = [];
    if (aiReady()) {
      try {
        const ai = await askJson(user.id, {
          task: `Write a short, honest and encouraging weekly report from these facts. Do not add numbers or claim improvement that is not in "improving".
"summary" is 2 to 4 sentences. "nextWeek" has 3 to 5 concrete actions. "focus_topic_ids" lists up to 5 ids from the topics given that deserve extra priority.`,
          content: JSON.stringify({ report: data, topics: topics.map((t) => ({ id: t.id, subject: t.subject, name: t.name, mastery: t.mastery, status: t.status })) }),
          schema: O({ summary: S, nextWeek: A(S), focus_topic_ids: A(I) }),
        });
        data.summary = ai.summary;
        data.nextWeek = ai.nextWeek;
        focus = ai.focus_topic_ids.slice(0, 5);
      } catch (err) {
        console.error('Weekly summary skipped:', err.message);
      }
    }
    if (!data.nextWeek.length) {
      data.nextWeek = revise.slice(0, 4).map((t) => `Revisit ${t.name} (${t.subject}).`);
      if (!data.nextWeek.length) data.nextWeek = ['Keep to your daily task and complete each check-in.'];
    }
    // Feed the report back into next week's timetable.
    tx(() => {
      run('UPDATE topics SET boost = 0 WHERE user_id = ?', user.id);
      for (const t of revise) {
        run('UPDATE topics SET boost = 20 WHERE id = ?', t.id);
        if (t.status === 'done') run('UPDATE topics SET review_due = ? WHERE id = ?', today, t.id);
      }
      for (const id of focus) run('UPDATE topics SET boost = boost + 10 WHERE id = ? AND user_id = ?', id, user.id);
      run(`INSERT INTO reports (user_id, week_end, data, created_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, week_end) DO UPDATE SET data = excluded.data, created_at = excluded.created_at`,
      user.id, today, JSON.stringify(data), new Date().toISOString());
    });
    rebuildPlan(user);
    return data;
  });
}
