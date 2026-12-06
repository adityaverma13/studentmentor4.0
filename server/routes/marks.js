import { Router } from 'express';
import { all, get, run } from '../db.js';
import { requireProfile } from '../auth.js';
import { upload, toBlocks } from '../uploads.js';
import { askJson, S, N, A, O, NULLABLE } from '../ai.js';
import { analyseExams } from '../analysis.js';
import { loadExams, rebuildPlan } from '../planner.js';
import { HttpError, bad, str, isDate, parse, once } from '../util.js';

export const router = Router();
router.use(requireProfile);

const EXTRACT = O({
  readable: { type: 'boolean' },
  problem: S,
  exams: A(O({
    name: S,
    date: NULLABLE(S),
    marks: A(O({
      subject: S, obtained: N, max: N,
      topics: A(O({ topic: S, obtained: N, max: N })),
    })),
    unclear: A(S),
  })),
});

router.post('/extract', upload.array('files', 5), async (req, res) => {
  if (!req.files?.length) throw bad('Choose at least one marksheet file.');
  const blocks = toBlocks(req.files);
  const result = await once(`marks:${req.user.id}`, () => askJson(req.user.id, {
    task: `Transcribe the attached marksheet(s). Report only marks that are actually printed. Never estimate or fill in a mark.
Create one exam entry per examination (a sheet may have several term columns). "date" is YYYY-MM-DD only if the exam date, or its month and year (use day 01), is shown; otherwise null.
If a subject shows only a letter grade with no number, or a value is hard to read, leave it out of "marks" and describe it in "unclear".
Skip total, percentage and rank rows. Fill "topics" only when topic or section marks are printed.
Do not copy names, roll numbers, addresses or other personal details.
If this is not a marksheet or cannot be read, set readable to false and explain in "problem".`,
    content: [...blocks, { type: 'text', text: 'Transcribe the marks.' }],
    schema: EXTRACT,
  }));
  if (!result.readable || !result.exams.some((e) => e.marks.length)) {
    throw new HttpError(422, result.problem || 'No marks could be read. Try a clearer photo, or type your marks in.');
  }
  res.json({ drafts: result.exams.filter((e) => e.marks.length) });
});

function readExam(body) {
  const name = str(body.name, 'Exam name', { max: 100 });
  if (!isDate(body.date)) throw bad('Add the date of this exam so results can be compared in order.');
  if (!Array.isArray(body.marks) || !body.marks.length || body.marks.length > 20) throw bad('Add between 1 and 20 subjects.');
  const check = (m, label) => {
    const obtained = Number(m.obtained);
    const max = Number(m.max);
    if (m.obtained === '' || !Number.isFinite(obtained) || !Number.isFinite(max) || max <= 0 || max > 10_000 || obtained < 0 || obtained > max) {
      throw bad(`Check the marks for ${label}. Marks scored cannot be more than the maximum.`);
    }
    return { obtained, max };
  };
  const marks = body.marks.map((m) => {
    const subject = str(m.subject, 'Subject name', { max: 50 });
    return {
      subject, ...check(m, subject),
      topics: (Array.isArray(m.topics) ? m.topics : []).slice(0, 30)
        .map((t) => { const topic = str(t.topic, 'Topic', { max: 100 }); return { topic, ...check(t, topic) }; }),
    };
  });
  return { name, date: body.date, marks };
}

function state(userId) {
  const exams = loadExams(userId).sort((a, b) => b.exam_date.localeCompare(a.exam_date));
  const report = parse(get("SELECT value FROM insights WHERE user_id = ? AND key = 'marks_report'", userId)?.value);
  return { exams, analysis: exams.length ? analyseExams(exams) : null, report };
}

router.get('/', (req, res) => res.json(state(req.user.id)));

router.post('/exams', (req, res) => {
  const exam = readExam(req.body);
  if (all('SELECT id FROM exams WHERE user_id = ?', req.user.id).length >= 40) throw bad('You can save up to 40 exams.');
  run('INSERT INTO exams (user_id, name, exam_date, marks, created_at) VALUES (?, ?, ?, ?, ?)',
    req.user.id, exam.name, exam.date, JSON.stringify(exam.marks), new Date().toISOString());
  run("DELETE FROM insights WHERE user_id = ? AND key = 'marks_report'", req.user.id);
  rebuildPlan(req.user);
  res.status(201).json(state(req.user.id));
});

router.delete('/exams/:id', (req, res) => {
  run('DELETE FROM exams WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id);
  run("DELETE FROM insights WHERE user_id = ? AND key = 'marks_report'", req.user.id);
  rebuildPlan(req.user);
  res.json(state(req.user.id));
});

router.post('/report', async (req, res) => {
  const { analysis } = state(req.user.id);
  if (!analysis) throw bad('Save at least one exam first.');
  const report = await once(`report:${req.user.id}`, () => askJson(req.user.id, {
    task: `Write a short, encouraging performance report. All numbers and levels were calculated by the app: use them exactly and do not calculate new ones.
Explain why each focus subject deserves attention without discouraging the student. Only mention topic weaknesses present in the data.
Only describe a change over time where "change" is not null, and remember that different exams may differ in difficulty.`,
    content: JSON.stringify({ student: { grade: req.user.profile.grade, goals: req.user.profile.goals }, analysis }),
    schema: O({ summary: S, focus: A(O({ subject: S, why: S, first_step: S })), strengths: S }),
  }));
  run("INSERT INTO insights (user_id, key, value) VALUES (?, 'marks_report', ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value",
    req.user.id, JSON.stringify(report));
  res.json(state(req.user.id));
});
