import { Router } from 'express';
import { all, get, run, tx } from '../db.js';
import { requireProfile } from '../auth.js';
import { upload, toBlocks } from '../uploads.js';
import { askJson, S, I, B, E, A, O } from '../ai.js';
import { analyseExams, subjectKey } from '../analysis.js';
import { loadExams, loadTopics, scoreTopics, priorityLabels, rebuildPlan } from '../planner.js';
import { HttpError, bad, str, parse, clamp, localNow, daysBetween, once } from '../util.js';

export const router = Router();
router.use(requireProfile);

const SCHEMA = O({
  readable: B,
  problem: S,
  coverage_note: S,
  topics: A(O({
    subject: S, chapter: S, name: S, why: S,
    importance: I,
    minutes: I,
    fundamental: B, quick_revision: B, needs_practice: B,
    evidence: E('past_papers', 'syllabus', 'ai_suggestion'),
    evidence_note: S,
    question_types: A(S),
    materials: A(S),
    practice_questions: A(S),
  })),
});

export function topicState(user) {
  const meta = get('SELECT source, has_papers, note, created_at FROM syllabi WHERE user_id = ?', user.id) || null;
  const today = localNow(user.profile.timezone).date;
  const topics = priorityLabels(scoreTopics(user, loadTopics(user.id), today)).sort((a, b) => b.score - a.score);
  return { meta, topics };
}

router.get('/', (req, res) => res.json(topicState(req.user)));

router.post('/analyze', upload.fields([{ name: 'syllabus', maxCount: 3 }, { name: 'papers', maxCount: 3 }]), async (req, res) => {
  const user = req.user;
  const p = user.profile;
  const mode = req.body.mode === 'upload' ? 'upload' : 'select';
  const syllabusFiles = req.files?.syllabus || [];
  const paperFiles = req.files?.papers || [];
  const pasted = str(req.body.text, 'Syllabus text', { max: 15_000, optional: true });
  if (mode === 'upload' && !syllabusFiles.length && !pasted) throw bad('Upload your syllabus or paste its text.');
  toBlocks([...syllabusFiles, ...paperFiles]); // checks the combined size
  const chosen = String(req.body.subjects || '').split('|').map((s) => s.trim()).filter((s) => p.subjects.includes(s));
  const subjects = chosen.length ? chosen : p.subjects;
  if (mode === 'select' && subjects.length > 6) throw bad('Choose up to 6 subjects at a time. You can add the others next.');
  const examName = str(req.body.exam_name, 'Exam name', { max: 100, optional: true });

  const exams = loadExams(user.id);
  const interview = parse(get('SELECT summary FROM interviews WHERE user_id = ?', user.id)?.summary);
  const content = [];
  if (mode === 'upload' && syllabusFiles.length) content.push({ type: 'text', text: 'SYLLABUS FILES:' }, ...toBlocks(syllabusFiles));
  if (paperFiles.length) content.push({ type: 'text', text: "PREVIOUS-YEAR OR SAMPLE PAPERS (supplied by the student, not independently verified):" }, ...toBlocks(paperFiles));
  content.push({
    type: 'text',
    text: JSON.stringify({
      grade: p.grade, board: p.board, exam: examName || 'next examination', subjects,
      days_until_exam: daysBetween(localNow(p.timezone).date, p.exam_date),
      pasted_syllabus: mode === 'upload' ? pasted : '',
      latest_marks: exams.length ? analyseExams(exams).subjects.map((s) => ({ subject: s.subject, percent: s.latest.pct, weakTopics: s.weakTopics })) : [],
      difficulties: interview,
    }),
  });

  const result = await once(`syllabus:${user.id}`, () => askJson(user.id, {
    task: `Identify the most important study topics for this student.
${mode === 'upload' ? 'Use ONLY topics that appear in the supplied syllabus.' : 'No syllabus document was supplied. Suggest a likely outline from general knowledge of this class and board; set every evidence to "ai_suggestion" and say in coverage_note that it must be checked against the official current syllabus.'}
${paperFiles.length ? 'You may use evidence "past_papers" only for topics you can actually see in the supplied papers; say what you saw in evidence_note, without inventing counts or years. question_types must come from those papers.' : 'No papers were supplied: never use evidence "past_papers", make no claims about past exam patterns, and describe question_types only as formats worth practising.'}
Use the subject names exactly as listed. Return at most 36 topics in total, shared sensibly across subjects with extra detail for weak ones. Within a subject, list topics in a good learning order.
For each: "why" is one or two sentences; importance is 1 to 5; minutes (20 to 90) is first-study time; materials has 1 or 2 suggestions such as the textbook chapter by name or a kind of activity (no links or page numbers); practice_questions has exactly 3 original questions.
In coverage_note, say what was covered and what was left out. If a document cannot be read or is not a syllabus, set readable false and explain in problem.`,
    content,
    schema: SCHEMA,
    maxTokens: 32_000,
  }));
  if (!result.readable || !result.topics.length) {
    throw new HttpError(422, result.problem || 'No topics could be found. Try a clearer file or paste the syllabus text.');
  }

  tx(() => {
    const analysed = new Set(subjects.map(subjectKey));
    const incoming = result.topics.slice(0, 36);
    for (const t of incoming) analysed.add(subjectKey(t.subject));
    const existing = loadTopics(user.id);
    const keyOf = (t) => `${subjectKey(t.subject)}|${t.name.toLowerCase().trim()}`;
    const previous = new Map(all('SELECT * FROM topics WHERE user_id = ?', user.id).map((t) => [keyOf(t), t]));
    // Replace only the subjects in this analysis, so subjects can be added a few at a time.
    for (const t of existing.filter((x) => analysed.has(subjectKey(x.subject)))) {
      run('UPDATE topics SET archived = 1 WHERE id = ?', t.id);
      run("DELETE FROM tasks WHERE topic_id = ? AND status = 'pending'", t.id);
      run("UPDATE tasks SET status = 'skipped' WHERE topic_id = ? AND status IN ('active', 'checking')", t.id);
    }
    incoming.forEach((t, index) => {
      const info = {
        why: t.why, fundamental: t.fundamental, quick_revision: t.quick_revision, needs_practice: t.needs_practice,
        evidence: mode === 'select' ? 'ai_suggestion' : (t.evidence === 'past_papers' && !paperFiles.length ? 'syllabus' : t.evidence),
        evidence_note: paperFiles.length ? t.evidence_note : '',
        question_types: t.question_types.slice(0, 5), materials: t.materials.slice(0, 3), practice_questions: t.practice_questions.slice(0, 5),
        source: mode, from_papers: paperFiles.length > 0,
      };
      const values = [t.subject, t.chapter, t.name, JSON.stringify(info), clamp(t.importance, 1, 5), clamp(t.minutes, 20, 90), index];
      const old = previous.get(keyOf(t));
      if (old) {
        run('UPDATE topics SET subject=?, chapter=?, name=?, info=?, importance=?, minutes=?, sort_order=?, archived=0 WHERE id=?', ...values, old.id);
      } else {
        run('INSERT INTO topics (subject, chapter, name, info, importance, minutes, sort_order, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', ...values, user.id);
      }
    });
    run(`INSERT INTO syllabi (user_id, source, has_papers, note, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET source=excluded.source, has_papers=excluded.has_papers, note=excluded.note, created_at=excluded.created_at`,
    user.id, mode, paperFiles.length ? 1 : 0, result.coverage_note, new Date().toISOString());
  });
  rebuildPlan(user);
  res.json(topicState(user));
});
