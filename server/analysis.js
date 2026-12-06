// Marks are calculated here in code, never by the AI, so the numbers are always exact.
export const level = (pct) => (pct >= 80 ? 'Strong' : pct >= 70 ? 'Good' : pct >= 50 ? 'Average' : 'Needs improvement');
export const subjectKey = (s) => {
  const k = s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return k === 'maths' || k === 'math' ? 'mathematics' : k;
};
const round = (n) => Math.round(n * 10) / 10;

/** exams: [{id, name, exam_date, marks:[{subject, obtained, max, topics}]}] */
export function analyseExams(exams) {
  const ordered = [...exams].sort((a, b) => a.exam_date.localeCompare(b.exam_date) || a.id - b.id);
  const bySubject = new Map();
  for (const exam of ordered) {
    for (const m of exam.marks) {
      const key = subjectKey(m.subject);
      if (!bySubject.has(key)) bySubject.set(key, { subject: m.subject, history: [] });
      const entry = bySubject.get(key);
      entry.subject = m.subject;
      entry.history.push({
        exam: exam.name, date: exam.exam_date, obtained: m.obtained, max: m.max,
        pct: round((m.obtained / m.max) * 100), topics: m.topics || [],
      });
    }
  }
  const subjects = [...bySubject.values()].map(({ subject, history }) => {
    const latest = history.at(-1);
    const previous = history.at(-2);
    const change = previous ? round(latest.pct - previous.pct) : null;
    return {
      subject, history, latest, change, level: level(latest.pct),
      declining: change !== null && change <= -5,
      weakTopics: latest.topics.filter((t) => t.max > 0 && t.obtained / t.max < 0.6).map((t) => t.topic),
    };
  }).sort((a, b) => a.latest.pct - b.latest.pct);

  const weak = subjects.filter((s) => s.latest.pct < 70);
  return {
    subjects,
    weakest: (weak.length ? weak : subjects.slice(0, 1)).slice(0, 3).map((s) => s.subject),
    strongest: [...subjects].reverse().slice(0, 2).map((s) => s.subject),
    declining: subjects.filter((s) => s.declining).map((s) => s.subject),
    average: subjects.length ? round(subjects.reduce((n, s) => n + s.latest.pct, 0) / subjects.length) : null,
  };
}
