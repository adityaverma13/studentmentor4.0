import { get } from '../db.js';
import { requireProfile } from '../auth.js';
import { refreshPlan, loadExams, loadTopics } from '../planner.js';
import { analyseExams } from '../analysis.js';
import { periodStats } from '../reports.js';
import { localNow, addDays, daysBetween } from '../util.js';
import { todayState } from './tasks.js';

export const dashboard = [requireProfile, (req, res) => {
  refreshPlan(req.user);
  const id = req.user.id;
  const today = localNow(req.user.profile.timezone).date;
  const week = periodStats(id, addDays(today, -6), today);
  const exams = loadExams(id);
  const topics = loadTopics(id);
  const analysis = exams.length ? analyseExams(exams) : null;

  // Study streak: days in a row with at least one finished task.
  let streak = 0;
  const studied = (d) => !!get("SELECT 1 AS x FROM tasks WHERE user_id = ? AND status = 'done' AND completed_date = ?", id, d);
  for (let d = studied(today) ? today : addDays(today, -1); studied(d); d = addDays(d, -1)) streak += 1;

  const { task, done, total, nextDate } = todayState(req.user);
  res.json({
    daysToExam: daysBetween(today, req.user.profile.exam_date),
    today: { task: task && { subject: task.subject, topic: task.topic, minutes: task.minutes, kind: task.kind, status: task.status, start_time: task.start_time }, done, total, nextDate },
    steps: {
      marks: exams.length > 0,
      interview: !!get('SELECT 1 AS x FROM interviews WHERE user_id = ? AND summary IS NOT NULL', id),
      syllabus: topics.length > 0,
      plan: !!get('SELECT 1 AS x FROM tasks WHERE user_id = ?', id),
    },
    week: { daily: week.daily, minutes: week.totalMinutes, completed: week.done.length, completion: week.completion },
    streak,
    topicsDone: topics.filter((t) => t.status === 'done').length,
    topicsTotal: topics.length,
    subjects: analysis ? analysis.subjects.map((s) => ({ subject: s.subject, pct: s.latest.pct, level: s.level, change: s.change })) : [],
  });
}];
