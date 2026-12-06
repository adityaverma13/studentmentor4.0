import { Router } from 'express';
import { all } from '../db.js';
import { requireProfile } from '../auth.js';
import { periodStats, examChanges, createReport, reportDue } from '../reports.js';
import { loadExams, loadTopics, refreshPlan } from '../planner.js';
import { analyseExams } from '../analysis.js';
import { localNow, addDays, parse } from '../util.js';

export const router = Router();
router.use(requireProfile);

const reports = (userId) => all('SELECT week_end, data FROM reports WHERE user_id = ? ORDER BY week_end DESC LIMIT 12', userId)
  .map((r) => ({ week_end: r.week_end, ...parse(r.data) }));

router.get('/', async (req, res) => {
  refreshPlan(req.user);
  if (reportDue(req.user)) await createReport(req.user).catch((e) => console.error(e.message));
  const range = req.query.days === '30' ? 30 : 7;
  const today = localNow(req.user.profile.timezone).date;
  const stats = periodStats(req.user.id, addDays(today, 1 - range), today);
  const topics = loadTopics(req.user.id);
  const exams = loadExams(req.user.id);
  const bySubject = {};
  for (const t of topics) {
    const s = (bySubject[t.subject] ||= { subject: t.subject, done: 0, total: 0, mastery: [] });
    s.total += 1;
    if (t.status === 'done') s.done += 1;
    if (t.mastery !== null) s.mastery.push(t.mastery);
  }
  const { done, missed, ...rest } = stats;
  res.json({
    ...rest,
    tasksCompleted: done.length,
    tasksMissed: missed.length,
    topicsDone: topics.filter((t) => t.status === 'done').length,
    topicsTotal: topics.length,
    topicSubjects: Object.values(bySubject).map((s) => ({
      ...s, mastery: s.mastery.length ? Math.round(s.mastery.reduce((a, b) => a + b, 0) / s.mastery.length) : null,
    })),
    exams: exams.length ? analyseExams(exams).subjects : [],
    changes: examChanges(req.user.id),
    reports: reports(req.user.id),
  });
});

router.post('/weekly', async (req, res) => {
  await createReport(req.user);
  res.json({ reports: reports(req.user.id) });
});
