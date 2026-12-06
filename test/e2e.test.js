// Full student journey against the real server, with the stand-in AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMockAi, requests } from './mock-ai.js';

const mock = await startMockAi();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-test-'));
Object.assign(process.env, { DATA_DIR: dir, ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${mock.address().port}`, CRON_SECRET: 'cron-test', NODE_ENV: 'test', APP_URL: '' });
const { app } = await import('../server/app.js');
const { db, all, run } = await import('../server/db.js');
const { dueNotifications } = await import('../server/scheduler.js');
const { freeWindows } = await import('../server/planner.js');
const { decide } = await import('../server/learning.js');
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); mock.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  return async (url, { method = 'GET', body, form, headers = {}, status = 200 } = {}) => {
    const res = await fetch(base + url, { method, headers: { 'X-Requested-With': 'studymentor', cookie, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: form || (body && JSON.stringify(body)) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    assert.equal(res.status, status, `${method} ${url} -> ${res.status} ${text.slice(0, 300)}`);
    return text.startsWith('{') ? JSON.parse(text) : text;
  };
}
const today = new Date().toISOString().slice(0, 10);
const later = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const profile = { grade: 'Class 10', school: 'Test School', board: 'CBSE', subjects: ['Mathematics', 'Science', 'English'], exam_date: later(40), daily_hours: 2, goals: 'Do better', study_time: '16:00', study_days: [0, 1, 2, 3, 4, 5, 6], school_days: [], school_start: '', school_end: '', wake_time: '00:00', sleep_time: '23:59', timezone: 'UTC' };
const a = client();
const b = client();
let recovery;
let taskId;

test('sign up, sign out, sign in, reset password', async () => {
  await a('/api/me', { status: 401 });
  await a('/api/auth/signup', { method: 'POST', body: { name: 'Asha', email: 'asha@example.com', password: 'short', consent: true }, status: 400 });
  await a('/api/auth/signup', { method: 'POST', body: { name: 'Asha', email: 'asha@example.com', password: 'password-123' }, status: 400 });
  const made = await a('/api/auth/signup', { method: 'POST', body: { name: 'Asha', email: 'Asha@Example.com', password: 'password-123', consent: true }, status: 201 });
  recovery = made.recoveryCode;
  assert.equal(made.user.email, 'asha@example.com');
  assert.ok(!JSON.stringify(made.user).includes('hash'));
  assert.ok(!all('SELECT password_hash FROM users')[0].password_hash.includes('password-123'));
  await b('/api/auth/signup', { method: 'POST', body: { name: 'Dup', email: 'asha@example.com', password: 'password-123', consent: true }, status: 409 });
  await a('/api/auth/logout', { method: 'POST' });
  await a('/api/me', { status: 401 });
  await a('/api/auth/login', { method: 'POST', body: { email: 'asha@example.com', password: 'wrong-password' }, status: 401 });
  await a('/api/auth/reset-password', { method: 'POST', body: { email: 'asha@example.com', password: 'new-password-1', recoveryCode: 'AAAAA' }, status: 401 });
  await a('/api/auth/reset-password', { method: 'POST', body: { email: 'asha@example.com', password: 'new-password-1', recoveryCode: recovery.toLowerCase() } });
  await a('/api/auth/logout', { method: 'POST' });
  await a('/api/auth/login', { method: 'POST', body: { email: 'asha@example.com', password: 'new-password-1' } });
  await a('/api/me');
});

test('cross-site requests are blocked', async () => {
  await a('/api/tutor', { method: 'DELETE', headers: { 'X-Requested-With': '' }, status: 403 });
  await a('/api/tutor', { method: 'DELETE', headers: { Origin: 'https://evil.example' }, status: 403 });
});

test('onboarding, marksheet, interview, syllabus, plan', async () => {
  await a('/api/dashboard', { status: 409 });
  await a('/api/profile', { method: 'PUT', body: { ...profile, subjects: [] }, status: 400 });
  await a('/api/profile', { method: 'PUT', body: profile });

  const bad = new FormData();
  bad.append('files', new Blob(['not a pdf']), 'x.pdf');
  await a('/api/marks/extract', { method: 'POST', form: bad, status: 400 });
  const form = new FormData();
  form.append('files', new Blob(['%PDF-1.4 sample']), 'marks.pdf');
  const { drafts } = await a('/api/marks/extract', { method: 'POST', form });
  assert.equal(requests.at(-1).messages[0].content[0].type, 'document');
  assert.equal(requests.at(-1).output_config.format.type, 'json_schema');
  assert.equal((await a('/api/marks')).exams.length, 0, 'nothing is saved before the student checks it');
  await a('/api/marks/exams', { method: 'POST', body: { ...drafts[0], marks: [{ subject: 'Mathematics', obtained: 120, max: 100 }] }, status: 400 });
  let marks = await a('/api/marks/exams', { method: 'POST', body: drafts[0], status: 201 });
  assert.deepEqual(marks.analysis.subjects.map((s) => s.level), ['Needs improvement', 'Average', 'Good', 'Strong']);
  assert.deepEqual((await a('/api/progress')).changes, [], 'one exam is not enough to claim improvement');
  marks = await a('/api/marks/exams', { method: 'POST', body: { name: 'Pre-board', date: '2026-11-10', marks: [{ subject: 'Maths', obtained: 29, max: 50 }, { subject: 'English', obtained: 70, max: 100 }] }, status: 201 });
  assert.deepEqual(marks.analysis.declining, ['English']);
  assert.equal(marks.analysis.subjects.find((s) => s.subject === 'Maths').change, 16);
  assert.ok((await a('/api/marks/report', { method: 'POST' })).report.summary);

  let interview = await a('/api/interview/next', { method: 'POST', body: {} });
  for (let i = 0; i < 5; i++) interview = await a('/api/interview/next', { method: 'POST', body: { answer: 'Numericals' } });
  assert.ok(interview.summary);

  // Without papers the app must not present anything as past-paper evidence.
  const sel = new FormData();
  sel.append('mode', 'select');
  let syllabus = await a('/api/syllabus/analyze', { method: 'POST', form: sel });
  assert.ok(syllabus.topics.every((t) => t.info.evidence === 'ai_suggestion'));
  const up = new FormData();
  up.append('mode', 'upload');
  up.append('text', 'Algebra, Chemistry, Light, Letter writing');
  syllabus = await a('/api/syllabus/analyze', { method: 'POST', form: up });
  assert.ok(syllabus.topics.every((t) => t.info.evidence === 'syllabus'));
  assert.equal(syllabus.topics.length, 5);
  assert.equal(syllabus.topics[0].subject, 'Mathematics');
  const plan = await a('/api/plan');
  assert.ok(plan.tasks.length >= 5);
});

test('one task at a time, with an understanding check', async () => {
  // Plan from midnight so the test does not depend on the time of day.
  let t = await a('/api/today');
  if (!t.task) t = await a('/api/today/extra', { method: 'POST' });
  assert.ok(t.task);
  taskId = t.task.id;
  const other = all("SELECT id FROM tasks WHERE status = 'pending' AND id != ? LIMIT 1", taskId)[0].id;
  await a(`/api/tasks/${other}/start`, { method: 'POST', status: 409 });
  await a(`/api/tasks/${taskId}/quiz`, { method: 'POST', body: { answers: [1, 1, 1, 1] }, status: 409 });
  assert.equal((await a(`/api/tasks/${taskId}/start`, { method: 'POST' })).task.lesson.examples.length, 2);
  const checking = await a(`/api/tasks/${taskId}/checkin`, { method: 'POST', body: { understood: 'no', difficulty: 'difficult', more: false, focus_minutes: 999 } });
  assert.equal(checking.task.quiz.length, 4);
  assert.ok(!JSON.stringify(checking).includes('answer_index'), 'answers stay on the server');
  assert.ok(!JSON.stringify(await a('/api/today')).includes('answer_index'));
  const topicId = checking.task.topic_id;
  const { result } = await a(`/api/tasks/${taskId}/quiz`, { method: 'POST', body: { answers: [0, 0, 0, 0] } });
  assert.equal(result.outcome, 'simplify');
  let topic = all('SELECT * FROM topics WHERE id = ?', topicId)[0];
  assert.deepEqual([topic.status, topic.level, topic.next_kind], ['learning', -1, 'learn']);

  t = await a('/api/today');
  if (!t.task) t = await a('/api/today/extra', { method: 'POST' });
  const id = t.task.id;
  const nextTopic = t.task.topic_id;
  await a(`/api/tasks/${id}/start`, { method: 'POST' });
  await a(`/api/tasks/${id}/checkin`, { method: 'POST', body: { understood: 'yes', difficulty: 'easy', more: false } });
  assert.equal((await a(`/api/tasks/${id}/quiz`, { method: 'POST', body: { answers: [1, 1, 1, 1] } })).result.outcome, 'advance');
  topic = all('SELECT * FROM topics WHERE id = ?', nextTopic)[0];
  assert.deepEqual([topic.status, topic.mastery > 0], ['done', true]);
  assert.ok(topic.review_due > today);
});

test('tutor, missed tasks, weekly report, dashboard', async () => {
  const chat = await a('/api/tutor', { method: 'POST', body: { message: 'Explain equations' } });
  assert.equal(chat.messages.length, 2);
  assert.match(requests.at(-1).system, /STUDENT RECORD/);
  run("UPDATE tasks SET date = ? WHERE id = (SELECT id FROM tasks WHERE status = 'pending' LIMIT 1)", later(-1));
  await a('/api/today');
  assert.equal(all("SELECT * FROM tasks WHERE status = 'missed'").length, 1);
  const { reports } = await a('/api/progress/weekly', { method: 'POST' });
  assert.equal(reports[0].tasksCompleted, 2);
  assert.equal(reports[0].tasksMissed, 1);
  assert.ok((await a('/api/progress?days=30')).daily.length === 30);
  assert.ok((await a('/api/dashboard')).streak === 1);
});

test("students cannot reach each other's records", async () => {
  await b('/api/auth/signup', { method: 'POST', body: { name: 'Ben', email: 'ben@example.com', password: 'password-123', consent: true }, status: 201 });
  await b('/api/profile', { method: 'PUT', body: profile });
  assert.equal((await b('/api/marks')).exams.length, 0);
  assert.equal((await b('/api/syllabus')).topics.length, 0);
  assert.equal((await b('/api/tutor')).messages.length, 0);
  assert.equal((await b('/api/plan')).tasks.length, 0);
  await b(`/api/tasks/${taskId}/reminder`, { method: 'PUT', body: { time: '10:00' }, status: 404 });
  await b(`/api/tasks/${taskId}/start`, { method: 'POST', status: 404 });
  const examId = (await a('/api/marks')).exams[0].id;
  await b(`/api/marks/exams/${examId}`, { method: 'DELETE' });
  assert.equal((await a('/api/marks')).exams.length, 2);
  const exported = await b('/api/auth/export');
  assert.ok(!JSON.stringify(exported).includes('asha@'));
});

test('push subscriptions only accept real push services; cron needs its secret', async () => {
  const keys = { p256dh: 'x', auth: 'y' };
  for (const endpoint of ['http://fcm.googleapis.com/a', 'https://127.0.0.1/a', 'https://fcm.googleapis.com.evil.example/a']) {
    await a('/api/notifications/subscribe', { method: 'POST', body: { subscription: { endpoint, keys } }, status: 400 });
  }
  await a('/api/notifications/subscribe', { method: 'POST', body: { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys } } });
  await a('/api/cron/tick', { method: 'POST', status: 404 });
  await a('/api/notifications/unsubscribe', { method: 'POST', body: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' } });
  await a('/api/cron/tick', { method: 'POST', headers: { 'x-cron-secret': 'cron-test' } });
});

test('reminder, timetable and next-step rules', () => {
  const prefs = { enabled: true, session: true, upcoming: true, pending: true, revision: true, goal: true, lead_minutes: 10, goal_time: '07:30', revision_time: '18:00' };
  const tasks = [{ topic_id: 1, status: 'pending', start_time: '16:00', minutes: 30, kind: 'learn', subject: 'Mathematics', topic: 'Linear Equations' }];
  const at = (minutes) => dueNotifications(prefs, tasks, { date: today, minutes }).map((n) => n.key.split(':')[0]);
  assert.deepEqual(at(950), ['soon']);
  assert.deepEqual(at(960), ['start']);
  assert.deepEqual(at(1005), ['pending']);
  assert.deepEqual(at(450), ['goal']);
  assert.deepEqual(at(700), []);
  assert.deepEqual(dueNotifications({ ...prefs, enabled: false }, tasks, { date: today, minutes: 960 }), []);
  const windows = freeWindows({ ...profile, wake_time: '06:30', sleep_time: '22:00', school_days: [0, 1, 2, 3, 4, 5, 6], school_start: '08:00', school_end: '17:00' }, today);
  assert.deepEqual(windows[0], [17 * 60, 22 * 60], 'never plans during school');
  const topic = { mastery: null, level: 0 };
  const args = { topic, task: { kind: 'learn' }, today, difficulty: 'easy', more: false };
  assert.equal(decide({ ...args, percent: 100, understood: 'yes' }).status, 'done');
  assert.equal(decide({ ...args, percent: 100, understood: 'no' }).status, 'learning');
  assert.equal(decide({ ...args, percent: 50, understood: 'yes' }).outcome, 'practise');
});

test('account deletion removes every record', async () => {
  await a('/api/auth/delete-account', { method: 'POST', body: { password: 'nope' }, status: 403 });
  await a('/api/auth/delete-account', { method: 'POST', body: { password: 'new-password-1' } });
  await a('/api/me', { status: 401 });
  for (const t of ['exams', 'topics', 'tasks', 'messages', 'reports', 'interviews']) {
    assert.equal(all(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id = 1`)[0].n, 0, t);
  }
});
