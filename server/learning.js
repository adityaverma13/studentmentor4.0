// AI lesson and quiz writing, plus the rules that decide what happens after a check-in.
import { askJson, S, I, A, O } from './ai.js';
import { HttpError, addDays, clamp } from './util.js';

const LEVELS = { '-1': 'simpler: very plain words, small steps, everyday examples, easier questions', 0: 'standard for this class', 1: 'stretch: assume the basics and add harder application questions' };

const describe = (user, task, topic) => JSON.stringify({
  grade: user.profile.grade, board: user.profile.board, subject: topic.subject, chapter: topic.chapter, topic: topic.name,
  session_type: task.kind, minutes: task.minutes, previous_mastery_percent: topic.mastery,
});

export function writeLesson(user, task, topic, level) {
  return askJson(user.id, {
    task: `Write one focused study session. Difficulty: ${LEVELS[level]}.
For "learn": explain the core idea, then 2 solved examples and 5 practice questions. For "revise": a brief recap, 1 example and 5 recall questions. For "practice": key reminders, 2 worked examples and 5 new questions.
"mission" is 3 short actions. "explanation" is 2 to 5 short paragraphs separated by blank lines. Keep the work achievable in the session length.
Check every worked solution and answer carefully.`,
    content: describe(user, task, topic),
    schema: O({
      mission: A(S), explanation: S, key_points: A(S),
      examples: A(O({ question: S, solution: S })),
      practice: A(O({ question: S, answer: S })),
    }),
  });
}

export async function writeQuiz(user, task, topic, level) {
  const out = await askJson(user.id, {
    task: `Write exactly 4 multiple-choice questions that check real understanding of this topic. Difficulty: ${LEVELS[level]}.
Each has exactly 4 distinct options with one correct answer. "answer_index" is 0 to 3. Vary which position is correct. "explanation" teaches why the answer is right. Solve each question yourself before choosing the answer.`,
    content: describe(user, task, topic),
    schema: O({ questions: A(O({ question: S, options: A(S), answer_index: I, explanation: S })) }),
  });
  const good = out.questions.filter((q) => q.options.length === 4 && q.answer_index >= 0 && q.answer_index < 4).slice(0, 5);
  if (good.length < 3) throw new HttpError(502, 'The quiz did not come through properly. Please try again.');
  return good;
}

/** Decides the topic's next step. A topic only counts as done once understanding is shown. */
export function decide({ topic, task, percent, understood, difficulty, more, today }) {
  const mastery = topic.mastery === null ? percent : Math.round(topic.mastery * 0.4 + percent * 0.6);
  const base = { mastery, review_due: null };
  if (percent < 50 || understood === 'no') {
    return { ...base, outcome: 'simplify', status: 'learning', next_kind: 'learn', level: -1,
      message: "This one needs another pass, and that's completely normal. Next time I'll explain it in simpler words with easier questions." };
  }
  if (percent < 75) {
    return { ...base, outcome: 'practise', status: 'learning', next_kind: 'practice', level: difficulty === 'difficult' ? -1 : 0,
      message: "You're getting there. A bit more practice on this topic comes next." };
  }
  const level = clamp(topic.level + (difficulty === 'difficult' ? 0 : 1), -1, 1);
  if (more) {
    return { ...base, outcome: 'practise', status: 'learning', next_kind: 'practice', level,
      message: 'Good work. As you asked, more practice on this topic comes next.' };
  }
  return { ...base, outcome: 'advance', status: 'done', next_kind: 'revise', level,
    review_due: addDays(today, task.kind === 'revise' ? 7 : 3),
    message: 'Well done. You showed you understand this, so you can move on. A short revision is scheduled for later.' };
}
