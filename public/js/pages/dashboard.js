import { html, set, api, ring, barChart, meter, tone, niceDate, niceTime, duration, pageHead, KIND } from '../lib.js';
import { state } from '../app.js';

export async function dashboard(el, alive) {
  const d = await api('/dashboard');
  if (!alive()) return;
  const setup = [
    ['marks', 'Add your marksheet', 'So your mentor knows your strong and weak subjects.'],
    ['interview', 'Tell your mentor what feels hard', 'A short chat, one question at a time.'],
    ['syllabus', 'Add your syllabus', 'This creates your topic list and timetable.'],
  ];
  const nextStep = setup.find(([k]) => !d.steps[k]);
  const href = { marks: 'marks', interview: 'weakness', syllabus: 'syllabus' };
  const t = d.today.task;
  const days = d.daysToExam;

  let focus;
  if (t) {
    focus = html`<article class="mission"><p class="mission-meta"><span class="chip">${t.status === 'pending' ? `Next at ${niceTime(t.start_time)}` : 'In progress'}</span><span>${KIND[t.kind]}, ${duration(t.minutes)}</span></p>
      <h2>${t.topic}</h2><p class="mission-subject">${t.subject}</p>
      <a class="btn big" href="#/today">${t.status === 'pending' ? 'Open my task' : 'Continue my task'}</a></article>`;
  } else if (d.steps.syllabus) {
    focus = html`<article class="mission"><h2>${d.today.done ? "Today's tasks are done" : 'Nothing planned for today'}</h2>
      <p>${d.today.nextDate ? `Your next task is on ${niceDate(d.today.nextDate, { weekday: 'long', day: 'numeric', month: 'short' })}.` : 'Check your study plan or exam date if you expected more.'}</p>
      <a class="btn" href="#/today">View today</a></article>`;
  } else {
    focus = html`<article class="mission"><p class="mission-meta"><span class="chip">Your next step</span></p>
      <h2>${(nextStep || setup[2])[1]}</h2><p>${(nextStep || setup[2])[2]}</p>
      <a class="btn big" href="#/${href[(nextStep || setup[2])[0]]}">Continue</a></article>`;
  }

  set(el, html`
    ${pageHead(`Hello, ${state.user.name.split(' ')[0]}`, days > 1 ? `${days} days until your exam. Focus on one thing.` : days === 1 ? 'Your exam is tomorrow. Keep it light and sleep well.' : days === 0 ? 'Your exam is today. All the best!' : 'Your exam date has passed. Add your next one in Settings.')}
    <div class="grid dash">
      <div class="stack">
        ${focus}
        ${nextStep ? html`<section class="card"><h2>Finish setting up</h2><ol class="setup">${setup.map(([k, title]) => html`<li class="${d.steps[k] ? 'done' : ''}"><a href="#/${href[k]}">${title}</a><span>${d.steps[k] ? 'Done' : 'To do'}</span></li>`)}</ol></section>` : ''}
        <section class="card"><div class="row between"><h2>Study time, last 7 days</h2><span class="muted">${duration(d.week.minutes)}</span></div>
          ${barChart(d.week.daily.map((x) => ({ label: niceDate(x.date, { weekday: 'short' }), value: x.minutes })))}</section>
      </div>
      <div class="stack">
        <section class="card rings">
          ${ring(d.today.total ? Math.round((d.today.done / d.today.total) * 100) : null, 'Today')}
          ${ring(d.week.completion, 'Tasks on track')}
          ${ring(d.topicsTotal ? Math.round((d.topicsDone / d.topicsTotal) * 100) : null, 'Topics done')}
        </section>
        <section class="card stat-row"><div><strong>${d.streak}</strong><span>day study streak</span></div><div><strong>${d.week.completed}</strong><span>tasks this week</span></div></section>
        <section class="card"><h2>Subjects</h2>
          ${d.subjects.length ? html`<ul class="subjects">${d.subjects.map((s) => html`<li><div class="row between"><span>${s.subject}</span><span class="muted">${s.pct}%, ${s.level}</span></div>${meter(s.pct, tone(s.pct))}</li>`)}</ul>`
    : html`<p class="muted">Your subject results appear after you <a href="#/marks">add a marksheet</a>.</p>`}
        </section>
      </div>
    </div>`);
}
