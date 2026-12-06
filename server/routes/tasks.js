import { Router } from 'express';
import { all, get, run, tx } from '../db.js';
import { requireProfile } from '../auth.js';
import { writeLesson, writeQuiz, decide } from '../learning.js';
import { rebuildPlan, refreshPlan } from '../planner.js';
import { HttpError, bad, parse, localNow, addDays, isTime, clamp, once } from '../util.js';

export const router = Router();
router.use(requireProfile);

const SELECT = `SELECT t.*, p.subject, p.chapter, p.name AS topic FROM tasks t JOIN topics p ON p.id = t.topic_id`;

/** What the browser may see. Quiz answers stay on the server until the quiz is submitted. */
export function present(t, { full = false } = {}) {
  if (!t) return null;
  const { quiz, lesson, result, user_id, ...rest } = t;
  const out = { ...rest, result: parse(result) };
  if (full) {
    out.lesson = parse(lesson);
    const q = parse(quiz);
    out.quiz = t.status === 'checking' && q ? q.questions.map(({ question, options }) => ({ question, options })) : null;
  }
  return out;
}

/** The single task a student should be working on right now. */
export function currentTask(user) {
  const today = localNow(user.profile.timezone).date;
  return get(`${SELECT} WHERE t.user_id = ? AND t.status IN ('active', 'checking') ORDER BY t.id LIMIT 1`, user.id)
    || get(`${SELECT} WHERE t.user_id = ? AND t.status = 'pending' AND t.date = ? ORDER BY t.start_time, t.id LIMIT 1`, user.id, today)
    || null;
}

export function todayState(user) {
  const today = localNow(user.profile.timezone).date;
  const count = (where, ...p) => get(`SELECT COUNT(*) AS n FROM tasks WHERE user_id = ? AND ${where}`, user.id, ...p).n;
  const done = count("status = 'done' AND completed_date = ?", today);
  const left = count("(status IN ('active','checking') OR (status = 'pending' AND date = ?))", today);
  const upcoming = get("SELECT date FROM tasks WHERE user_id = ? AND status = 'pending' AND date > ? ORDER BY date, start_time LIMIT 1", user.id, today);
  return {
    today, done, total: done + left,
    task: present(currentTask(user), { full: true }),
    nextDate: upcoming?.date || null,
    hasTopics: !!get('SELECT 1 AS x FROM topics WHERE user_id = ? AND archived = 0', user.id),
  };
}

router.get('/today', (req, res) => {
  refreshPlan(req.user);
  res.json(todayState(req.user));
});

/** Student chose to keep going: bring the next planned task to today. */
router.post('/today/extra', (req, res) => {
  const today = localNow(req.user.profile.timezone);
  if (currentTask(req.user)) return res.json(todayState(req.user));
  const next = get("SELECT id FROM tasks WHERE user_id = ? AND status = 'pending' AND date > ? ORDER BY date, start_time LIMIT 1", req.user.id, today.date);
  if (!next) throw bad('There are no more planned tasks to bring forward.');
  run('UPDATE tasks SET date = ?, start_time = ? WHERE id = ?', today.date, today.time, next.id);
  res.json(todayState(req.user));
});

router.get('/plan', (req, res) => {
  refreshPlan(req.user);
  const today = localNow(req.user.profile.timezone).date;
  const tasks = all(`${SELECT} WHERE t.user_id = ? AND t.date >= ? AND t.status != 'skipped' ORDER BY t.date, t.start_time`, req.user.id, addDays(today, -3));
  res.json({ today, tasks: tasks.map((t) => present(t)) });
});

router.post('/plan/rebuild', (req, res) => {
  rebuildPlan(req.user);
  res.json({ ok: true });
});

function own(req) {
  const task = get(`${SELECT} WHERE t.id = ? AND t.user_id = ?`, Number(req.params.id), req.user.id);
  if (!task) throw new HttpError(404, 'That task is no longer in your plan. Refresh to see the latest one.');
  return task;
}
function mustBeCurrent(req, ...statuses) {
  const task = own(req);
  if (currentTask(req.user)?.id !== task.id) throw new HttpError(409, 'Finish your current task first. One task at a time.');
  if (!statuses.includes(task.status)) throw new HttpError(409, 'This task has already moved on. Refresh the page.');
  return task;
}
const topicOf = (task) => get('SELECT * FROM topics WHERE id = ?', task.topic_id);
const reload = (id) => present(get(`${SELECT} WHERE t.id = ?`, id), { full: true });

router.put('/tasks/:id/reminder', (req, res) => {
  const task = own(req);
  const time = req.body.time || null;
  if (time && !isTime(time)) throw bad('Choose a valid reminder time.');
  run('UPDATE tasks SET reminder_time = ? WHERE id = ?', time, task.id);
  res.json({ task: reload(task.id) });
});

router.post('/tasks/:id/start', async (req, res) => {
  await once(`task:${req.user.id}`, async () => {
    const task = mustBeCurrent(req, 'pending', 'active');
    if (!task.lesson) {
      const topic = topicOf(task);
      const lesson = await writeLesson(req.user, task, topic, topic.level);
      run('UPDATE tasks SET lesson = ? WHERE id = ?', JSON.stringify(lesson), task.id);
    }
    run("UPDATE tasks SET status = 'active', started_at = COALESCE(started_at, ?) WHERE id = ? AND status IN ('pending','active')", new Date().toISOString(), task.id);
  });
  res.json({ task: reload(Number(req.params.id)) });
});

router.post('/tasks/:id/simplify', async (req, res) => {
  await once(`task:${req.user.id}`, async () => {
    const task = mustBeCurrent(req, 'active');
    const lesson = await writeLesson(req.user, task, topicOf(task), -1);
    run('UPDATE tasks SET lesson = ? WHERE id = ?', JSON.stringify(lesson), task.id);
  });
  res.json({ task: reload(Number(req.params.id)) });
});

router.post('/tasks/:id/checkin', async (req, res) => {
  const { understood, difficulty } = req.body;
  if (!['yes', 'partly', 'no'].includes(understood)) throw bad('Tell me whether you understood the topic.');
  if (!['easy', 'medium', 'difficult'].includes(difficulty)) throw bad('Tell me how hard the task felt.');
  await once(`task:${req.user.id}`, async () => {
    const task = mustBeCurrent(req, 'active');
    const topic = topicOf(task);
    const level = understood === 'no' || difficulty === 'difficult' ? -1 : topic.level;
    const questions = await writeQuiz(req.user, task, topic, level);
    const elapsed = Math.max(1, Math.round((Date.now() - Date.parse(task.started_at)) / 60_000));
    const focused = clamp(Math.round(Number(req.body.focus_minutes) || 0), 0, Math.min(elapsed, 240));
    run("UPDATE tasks SET status = 'checking', quiz = ?, actual_minutes = ? WHERE id = ?",
      JSON.stringify({ questions, answers: { understood, difficulty, more: req.body.more === true } }), focused, task.id);
  });
  res.json({ task: reload(Number(req.params.id)) });
});

router.post('/tasks/:id/quiz', async (req, res) => {
  const task = mustBeCurrent(req, 'checking');
  const { questions, answers } = parse(task.quiz);
  const given = req.body.answers;
  if (!Array.isArray(given) || given.length !== questions.length || given.some((a) => !Number.isInteger(a) || a < 0 || a > 3)) {
    throw bad('Answer every question first.');
  }
  const score = questions.filter((q, i) => q.answer_index === given[i]).length;
  const percent = Math.round((score / questions.length) * 100);
  const today = localNow(req.user.profile.timezone).date;
  const topic = topicOf(task);
  const next = decide({ topic, task, percent, today, ...answers });
  const result = {
    score, total: questions.length, percent, ...answers, outcome: next.outcome, message: next.message,
    review: questions.map((q, i) => ({ ...q, chosen: given[i], correct: q.answer_index === given[i] })),
  };
  tx(() => {
    run("UPDATE tasks SET status = 'done', completed_at = ?, completed_date = ?, result = ? WHERE id = ?",
      new Date().toISOString(), today, JSON.stringify(result), task.id);
    run('UPDATE topics SET mastery = ?, status = ?, next_kind = ?, level = ?, review_due = ? WHERE id = ?',
      next.mastery, next.status, next.next_kind, next.level, next.review_due, topic.id);
  });
  rebuildPlan(req.user);
  res.json({ result });
});
