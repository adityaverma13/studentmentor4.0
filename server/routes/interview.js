import { Router } from 'express';
import { get, run } from '../db.js';
import { requireProfile } from '../auth.js';
import { askJson, S, B, A, O, NULLABLE } from '../ai.js';
import { analyseExams } from '../analysis.js';
import { loadExams, rebuildPlan } from '../planner.js';
import { bad, str, parse, once } from '../util.js';

export const router = Router();
router.use(requireProfile);
const MIN_QUESTIONS = 5;
const MAX_QUESTIONS = 8;

const SCHEMA = O({
  done: B,
  reply: S,
  question: S,
  options: A(S),
  summary: NULLABLE(O({
    overview: S,
    reasons: A(O({ reason: S, what_helps: S })),
    focus_subjects: A(S),
    hard_chapters: A(S),
    strategy: A(S),
  })),
});

const load = (userId) => {
  const row = get('SELECT * FROM interviews WHERE user_id = ?', userId);
  return { messages: parse(row?.messages, []), summary: parse(row?.summary) };
};
const save = (userId, s) => run(
  'INSERT INTO interviews (user_id, messages, summary) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET messages = excluded.messages, summary = excluded.summary',
  userId, JSON.stringify(s.messages), s.summary ? JSON.stringify(s.summary) : null,
);

async function nextStep(user, messages) {
  const asked = messages.filter((m) => m.role === 'mentor').length;
  const exams = loadExams(user.id);
  return askJson(user.id, {
    task: `You are interviewing a student, like a friendly teacher, to find the real reasons behind low marks.
Ask exactly ONE short question at a time and build on earlier answers. Across the interview cover: hardest subject, understanding versus remembering, numerical or application problems, exam time management, concentration, homework and revision habits, and the hardest chapters.
"reply" is one short warm sentence responding to the last answer (empty for the first question).
"options" holds 2 to 5 short tap-to-answer choices, or is empty when a typed answer is better (such as naming chapters).
Ask at least ${MIN_QUESTIONS} and at most ${MAX_QUESTIONS} questions. You have asked ${asked} so far. ${asked >= MAX_QUESTIONS ? 'You must finish now.' : ''}
When finished, set done to true, leave question and options empty, and fill summary. Base it only on what the student said and the marks given. focus_subjects must use names from the student's subject list. While not done, summary is null.
Do not diagnose any medical or learning condition.`,
    content: JSON.stringify({
      subjects: user.profile.subjects, grade: user.profile.grade, goals: user.profile.goals,
      marks: exams.length ? analyseExams(exams).subjects.map((s) => ({ subject: s.subject, percent: s.latest.pct, weakTopics: s.weakTopics })) : 'not provided',
      conversation: messages,
    }),
    schema: SCHEMA,
  });
}

router.get('/', (req, res) => res.json(load(req.user.id)));

/** Starts the interview, or answers the open question. */
router.post('/next', async (req, res) => {
  const result = await once(`interview:${req.user.id}`, async () => {
    const s = load(req.user.id);
    if (s.summary) return s;
    const waiting = s.messages.at(-1)?.role === 'mentor';
    if (waiting) {
      if (!req.body.answer) return s;
      s.messages.push({ role: 'student', text: str(req.body.answer, 'Your answer', { max: 600 }) });
    } else if (req.body.answer && !s.messages.length) {
      throw bad('Start the interview first.');
    }
    const asked = s.messages.filter((m) => m.role === 'mentor').length;
    const step = await nextStep(req.user, s.messages);
    const finish = (step.done && asked >= MIN_QUESTIONS && step.summary) || (asked >= MAX_QUESTIONS && step.summary);
    if (finish) s.summary = step.summary;
    else {
      if (!step.question || asked >= MAX_QUESTIONS) throw bad('The mentor could not continue. Please send your answer again.');
      s.messages.push({ role: 'mentor', reply: step.reply, text: step.question, options: step.options.slice(0, 5) });
    }
    save(req.user.id, s);
    if (finish) rebuildPlan(req.user);
    return s;
  });
  res.json(result);
});

router.delete('/', (req, res) => {
  run('DELETE FROM interviews WHERE user_id = ?', req.user.id);
  res.json(load(req.user.id));
});
