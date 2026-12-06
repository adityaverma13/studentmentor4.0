// A stand-in for the AI service, used only by automated tests. It returns fixed sample data.
import http from 'node:http';

export const requests = [];
const q = (n) => ({ question: `Sample check question ${n}?`, options: ['Option A', 'Option B', 'Option C', 'Option D'], answer_index: 1, explanation: 'Sample explanation.' });

function reply(body) {
  const props = body.output_config?.format?.schema?.properties;
  if (!props) return 'Here is a **simple** explanation:\n\n1. Keep both sides balanced.\n2. Solve for x.';
  const asked = () => JSON.parse(body.messages[0].content).conversation.filter((m) => m.role === 'mentor').length;
  if (props.exams) return { readable: true, problem: '', exams: [{ name: 'Half-yearly', date: '2026-09-15', unclear: [], marks: [
    { subject: 'Mathematics', obtained: 42, max: 100, topics: [] }, { subject: 'Science', obtained: 68, max: 100, topics: [] },
    { subject: 'English', obtained: 85, max: 100, topics: [] }, { subject: 'Social Science', obtained: 76, max: 100, topics: [] }] }] };
  if (props.focus && props.strengths) return { summary: 'You have a solid base to build on.', strengths: 'English is a clear strength.', focus: [{ subject: 'Mathematics', why: 'It has the most room to grow.', first_step: 'Revise linear equations.' }] };
  if (props.done) {
    const done = asked() >= 5;
    return { done, reply: asked() ? 'Thanks for telling me.' : '', question: done ? '' : `Which of these feels hardest? (question ${asked() + 1})`, options: done ? [] : ['Remembering', 'Numericals', 'Time'],
      summary: done ? { overview: 'Numerical practice is the main difficulty.', reasons: [{ reason: 'Little practice.', what_helps: 'Short daily sets.' }], focus_subjects: ['Mathematics'], hard_chapters: ['Linear Equations'], strategy: ['Practise daily.'] } : null };
  }
  if (props.coverage_note) {
    const t = (subject, chapter, name, importance, evidence = 'past_papers') => ({ subject, chapter, name, why: 'It supports later chapters.', importance, minutes: 30, fundamental: importance === 5, quick_revision: false, needs_practice: true, evidence, evidence_note: 'Sample note', question_types: ['Short answer'], materials: ['Textbook chapter'], practice_questions: ['Q1', 'Q2', 'Q3'] });
    return { readable: true, problem: '', coverage_note: 'Sample coverage.', topics: [t('Mathematics', 'Algebra', 'Linear Equations', 5), t('Mathematics', 'Algebra', 'Quadratic Equations', 4), t('Science', 'Chemistry', 'Chemical Reactions', 4), t('Science', 'Physics', 'Light', 3), t('English', 'Writing', 'Letter Writing', 2)] };
  }
  if (props.mission) return { mission: ['Understand the basic concept', 'Study two solved examples', 'Solve five practice questions'], explanation: 'An equation is like a balance.\n\nDo the same thing to both sides.', key_points: ['Keep it balanced'], examples: [{ question: 'x + 2 = 5', solution: 'x = 3' }, { question: '2x = 8', solution: 'x = 4' }], practice: [1, 2, 3, 4, 5].map((n) => ({ question: `x + ${n} = 10`, answer: `x = ${10 - n}` })) };
  if (props.questions) return { questions: [q(1), q(2), q(3), q(4)] };
  if (props.nextWeek) return { summary: 'A steady week.', nextWeek: ['Practise linear equations.'], focus_topic_ids: [] };
  return {};
}

export function startMockAi(port = 0) {
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw);
      requests.push(body);
      const out = reply(body);
      const text = typeof out === 'string' ? out : JSON.stringify(out);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send('message_start', { message: { id: 'msg_test', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      send('content_block_delta', { index: 0, delta: { type: 'text_delta', text } });
      send('content_block_stop', { index: 0 });
      send('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } });
      send('message_stop', {});
      res.end();
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}
