import { html, set, api, busy, toast, $, $$, duration, niceDate, niceTime, paragraphs, empty, pageHead, KIND } from '../lib.js';

// Focus timer: counts only while the study screen is open and visible. Saved per task.
const store = {
  get: (id) => { try { return Number(localStorage.getItem(`focus:${id}`)) || 0; } catch { return 0; } },
  set: (id, v) => { try { localStorage.setItem(`focus:${id}`, v); } catch { /* private mode */ } },
};

const MISSION = { learn: ['Understand the basic idea', 'Study the solved examples', 'Try the practice questions'], revise: ['Recall the key ideas', 'Check one example', 'Answer the recall questions'], practice: ['Look over the key reminders', 'Study the worked examples', 'Solve the practice questions'] };

export async function today(el, alive) {
  let data = await api('/today');
  if (!alive()) return;
  let timer;
  let result = null;
  const stop = () => clearInterval(timer);
  window.addEventListener('page-leave', stop, { once: true });

  async function reload() {
    data = await api('/today');
    result = null;
    if (alive()) { draw(); window.scrollTo(0, 0); }
  }
  const update = (task) => { data.task = task; if (alive()) { draw(); window.scrollTo(0, 0); } };
  const act = (button, label, path, body) => busy(button, label, async () => update((await api(`/tasks/${data.task.id}${path}`, { method: 'POST', body })).task));

  function draw() {
    stop();
    const t = data.task;
    if (result) return drawResult();
    if (!t) return drawEmpty();
    if (t.status === 'checking') return drawQuiz(t);
    if (t.status === 'active' && t.lesson) return drawStudy(t);

    const mission = t.lesson?.mission || MISSION[t.kind];
    set(el, html`<div class="narrow focus-page">
      <p class="muted">Today's task${data.total > 1 ? `. ${data.done} of ${data.total} done` : ''}</p>
      <div class="deck ${data.total - data.done > 1 ? '' : 'single'}"><article class="mission">
        <p class="mission-meta"><span class="chip">${KIND[t.kind]}</span><span>${duration(t.minutes)}</span><span>Planned for ${niceTime(t.start_time)}</span></p>
        <h1>${t.topic}</h1><p class="mission-subject">${t.subject}, ${t.chapter}</p>
        <h2 class="mission-label">Your mission</h2><ul class="checks">${mission.map((m) => html`<li>${m}</li>`)}</ul>
        <button class="btn big block" id="start">Start task</button>
      </article></div></div>`);
    $('#start', el).addEventListener('click', (e) => act(e.currentTarget, 'Preparing your lesson…', '/start'));
  }

  function drawStudy(t) {
    const l = t.lesson;
    let seconds = store.get(t.id);
    const label = () => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    set(el, html`<div class="narrow study">
      <div class="study-bar"><div><strong>${t.topic}</strong><span class="muted small">${t.subject}, aim for ${duration(t.minutes)}</span></div>
        <span class="clock" role="timer" aria-label="Focus time">${label()}</span></div>
      <section class="card"><h2>Your mission</h2><ul class="checks">${l.mission.map((m) => html`<li>${m}</li>`)}</ul></section>
      <section class="card prose"><h2>Understand it</h2>${paragraphs(l.explanation)}<h3>Key points</h3><ul>${l.key_points.map((k) => html`<li>${k}</li>`)}</ul>
        <div class="row wrap-row"><button class="btn quiet" id="simpler">Explain it more simply</button><a class="btn quiet" href="#/tutor">Ask the tutor</a></div></section>
      <section class="card prose"><h2>Solved examples</h2>${l.examples.map((x, i) => html`<div class="example"><h3>Example ${i + 1}</h3><p class="pre">${x.question}</p><p class="pre solution">${x.solution}</p></div>`)}</section>
      <section class="card prose"><h2>Practice</h2><p class="muted">Try each one before opening the answer.</p><ol>${l.practice.map((q) => html`<li><p class="pre">${q.question}</p><details><summary>Show answer</summary><p class="pre">${q.answer}</p></details></li>`)}</ol></section>
      <p class="muted small">Lessons are written by AI and can contain mistakes. Check important facts with your textbook or teacher.</p>
      <section class="card" id="checkin-start"><h2>Finished studying?</h2><p>Answer three questions, then take a short check.</p><button class="btn big" id="finish">I've finished studying</button></section>
      <form class="card" id="checkin" hidden>
        ${[['understood', 'Did you understand this topic?', [['yes', 'Yes'], ['partly', 'Partly'], ['no', 'Not yet']]], ['difficulty', 'Was this task easy, medium or difficult?', [['easy', 'Easy'], ['medium', 'Medium'], ['difficult', 'Difficult']]], ['more', 'Would you like to practise more?', [['yes', 'Yes'], ['no', 'No']]]]
    .map(([name, q, opts]) => html`<fieldset><legend>${q}</legend><div class="pills">${opts.map(([v, text]) => html`<label class="pill"><input type="radio" name="${name}" value="${v}" required><span>${text}</span></label>`)}</div></fieldset>`)}
        <button class="btn big" type="submit">Check my understanding</button></form>
    </div>`);
    timer = setInterval(() => {
      if (document.hidden) return;
      seconds += 1;
      store.set(t.id, seconds);
      const clock = $('.clock', el);
      if (clock) clock.textContent = label(); else stop();
    }, 1000);
    $('#simpler', el).addEventListener('click', (e) => act(e.currentTarget, 'Rewriting…', '/simplify'));
    $('#finish', el).addEventListener('click', () => {
      $('#checkin', el).hidden = false;
      $('#checkin-start', el).hidden = true;
      $('#checkin', el).scrollIntoView({ block: 'center' });
    });
    $('#checkin', el).addEventListener('submit', (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      act($('[type=submit]', e.target), 'Writing your check…', '/checkin', { understood: f.understood, difficulty: f.difficulty, more: f.more === 'yes', focus_minutes: Math.round(seconds / 60) });
    });
  }

  function drawQuiz(t) {
    set(el, html`<div class="narrow">${pageHead('Quick check', `${t.subject}: ${t.topic}. This decides what you study next.`)}
      <form id="quiz">${t.quiz.map((q, i) => html`<fieldset class="card"><legend class="sr">Question ${i + 1}</legend><p class="pre"><strong>${i + 1}. ${q.question}</strong></p><div class="choices">${q.options.map((o, j) => html`<label class="choice"><input type="radio" name="q${i}" value="${j}" required><span>${o}</span></label>`)}</div></fieldset>`)}
      <button class="btn big" type="submit">Submit answers</button></form></div>`);
    $('#quiz', el).addEventListener('submit', (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const answers = t.quiz.map((_, i) => (f.get(`q${i}`) === null ? null : Number(f.get(`q${i}`))));
      if (answers.includes(null)) return toast('Answer every question first', 'error');
      busy($('[type=submit]', e.target), 'Checking…', async () => {
        result = (await api(`/tasks/${t.id}/quiz`, { method: 'POST', body: { answers } })).result;
        try { localStorage.removeItem(`focus:${t.id}`); } catch { /* ignore */ }
        if (alive()) { draw(); window.scrollTo(0, 0); }
      });
    });
  }

  function drawResult() {
    set(el, html`<div class="narrow">
      <section class="card result"><p class="score">${result.score} of ${result.total} correct</p><h1>${result.message}</h1>
        <div class="row wrap-row"><button class="btn big" id="next">Show my next step</button>${result.outcome !== 'advance' ? html`<a class="btn quiet" href="#/tutor">Ask the tutor about this</a>` : ''}</div></section>
      <h2>Review your answers</h2>
      ${result.review.map((q, i) => html`<section class="card review ${q.correct ? 'right-answer' : 'wrong-answer'}"><p class="pre"><strong>${i + 1}. ${q.question}</strong></p>
        <p>${q.correct ? 'Correct:' : 'You chose:'} ${q.options[q.chosen]}</p>${q.correct ? '' : html`<p>Correct answer: ${q.options[q.answer_index]}</p>`}<p class="muted pre">${q.explanation}</p></section>`)}
    </div>`);
    $('#next', el).addEventListener('click', (e) => busy(e.currentTarget, 'Loading…', reload));
  }

  function drawEmpty() {
    if (!data.hasTopics) {
      set(el, empty('No task yet', 'Add your syllabus so your mentor can choose your first task.', html`<a class="btn" href="#/syllabus">Add syllabus</a>`));
      return;
    }
    set(el, html`<div class="narrow">${empty(data.done ? 'Great work. You are done for today.' : 'Nothing planned for today',
      data.nextDate ? `Your next task is planned for ${niceDate(data.nextDate, { weekday: 'long', day: 'numeric', month: 'short' })}. Rest is part of studying too.` : 'No more tasks are planned. Check your exam date, study days and daily hours in Settings.',
      html`<div class="row center">${data.nextDate ? html`<button class="btn" id="extra">Do one more task now</button>` : html`<a class="btn" href="#/settings">Open Settings</a>`}<a class="btn quiet" href="#/progress">See my progress</a></div>`)}</div>`);
    $('#extra', el)?.addEventListener('click', (e) => busy(e.currentTarget, 'Getting it ready…', async () => {
      data = await api('/today/extra', { method: 'POST' });
      if (alive()) draw();
    }));
  }
  draw();
}
