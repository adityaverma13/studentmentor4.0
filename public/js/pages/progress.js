import { html, set, api, busy, toast, $, on, ring, barChart, lineChart, meter, niceDate, duration, pageHead } from '../lib.js';

const list = (items, fallback) => (items.length ? html`<ul>${items.map((i) => html`<li>${i}</li>`)}</ul>` : html`<p class="muted">${fallback}</p>`);

const report = (r) => html`<div class="report prose">
  ${r.summary ? html`<p>${r.summary}</p>` : ''}
  <p><strong>${r.tasksCompleted}</strong> tasks completed, <strong>${r.tasksMissed}</strong> missed, <strong>${duration(r.minutes)}</strong> of focus time.</p>
  <div class="grid two">
    <div><h4>What you studied</h4>${list(r.studied, 'No completed tasks in this period.')}</div>
    <div><h4>Quiz average by subject</h4>${list(r.quizBySubject.filter((q) => q.quizAverage !== null).map((q) => `${q.subject}: ${q.quizAverage}%`), 'No quizzes yet.')}</div>
    <div><h4>Subjects improving (exam results)</h4>${list(r.improving.map((c) => `${c.subject}: improved from ${c.from}% to ${c.to}%`), 'No comparable exam results show a rise yet.')}</div>
    <div><h4>Subjects needing attention</h4>${list(r.attention, 'None flagged.')}</div>
    <div><h4>Topics you understand well</h4>${list(r.understood, 'These appear as you pass checks.')}</div>
    <div><h4>Topics to revise</h4>${list(r.revision, 'None flagged.')}</div>
  </div>
  <h4>Plan for next week</h4><ul>${r.nextWeek.map((n) => html`<li>${n}</li>`)}</ul></div>`;

export async function progress(el, alive) {
  let range = 7;
  let data = await api('/progress?days=7');
  if (!alive()) return;

  function draw() {
    const quiz = data.quiz.slice(-12);
    set(el, html`${pageHead('Progress report', 'Based on your completed tasks, quizzes and exam results.',
      html`<div class="segment" role="group" aria-label="Report period"><button data-range="7" aria-pressed="${range === 7}">Weekly</button><button data-range="30" aria-pressed="${range === 30}">Monthly</button></div>`)}
      <section class="card rings">
        ${ring(data.completion, 'Tasks completed on time')}
        ${ring(data.topicsTotal ? Math.round((data.topicsDone / data.topicsTotal) * 100) : null, 'Topics completed')}
        ${ring(quiz.length ? Math.round(data.quiz.reduce((n, q) => n + q.percent, 0) / data.quiz.length) : null, 'Quiz average')}
        <dl class="facts"><dt>Tasks done</dt><dd>${data.tasksCompleted}</dd><dt>Tasks missed</dt><dd>${data.tasksMissed}</dd><dt>Topics remaining</dt><dd>${data.topicsTotal - data.topicsDone}</dd></dl>
      </section>
      <div class="grid two section-block">
        <section class="card"><div class="row between"><h2>Daily study time</h2><span class="muted">${duration(data.totalMinutes)}</span></div>
          ${barChart(data.daily.map((d) => ({ label: niceDate(d.date, range === 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' }), value: d.minutes })))}</section>
        <section class="card"><h2>Quiz performance</h2>${quiz.length ? lineChart(quiz.map((q) => ({ label: niceDate(q.date), value: q.percent })), 'Quiz scores') : html`<p class="muted">Finish a task check to see your scores.</p>`}</section>
      </div>
      <section class="section-block"><h2>Academic improvement</h2><div class="card">
        ${data.changes.length ? html`<ul class="list">${data.changes.map((c) => html`<li class="row between wrap-row"><span><strong>${c.subject}</strong>: ${c.change > 0 ? 'improved' : c.change < 0 ? 'dropped' : 'stayed'} from ${c.from}% to ${c.to}%</span><span class="muted small">${c.fromExam} compared with ${c.toExam}</span></li>`)}</ul><p class="muted small">Exams can differ in difficulty and coverage, so read changes with that in mind.</p>`
      : html`<p>Improvement appears once you have saved two exams with the same subject. Quiz scores are not counted as exam improvement. <a href="#/marks">Add marks</a></p>`}
        ${data.exams.some((s) => s.history.length > 1) ? html`<div class="grid three">${data.exams.filter((s) => s.history.length > 1).map((s) => html`<div><h3>${s.subject}</h3>${lineChart(s.history.map((h) => ({ label: h.exam.slice(0, 18), value: h.pct })), s.subject)}</div>`)}</div>` : ''}
      </div></section>
      <section class="section-block"><h2>Topics by subject</h2><div class="card">
        ${data.topicSubjects.length ? html`<ul class="subjects">${data.topicSubjects.map((s) => html`<li><div class="row between"><span>${s.subject}</span><span class="muted">${s.done} of ${s.total} done${s.mastery !== null ? `, understanding ${s.mastery}%` : ''}</span></div>${meter((s.done / s.total) * 100)}</li>`)}</ul>` : html`<p class="muted">Add your syllabus to track topics.</p>`}
      </div></section>
      <section class="section-block"><div class="row between wrap-row"><h2>Weekly AI report</h2><button class="btn quiet" id="make">Create report now</button></div>
        <p class="muted">A report is created automatically each week you study, and your plan adjusts to it.</p>
        ${data.reports.length ? data.reports.map((r, i) => html`<details class="topic" ${i === 0 ? 'open' : ''}><summary><strong>${niceDate(r.from)} to ${niceDate(r.to)}</strong></summary><div class="topic-body">${report(r)}</div></details>`) : html`<div class="card"><p class="muted">No report yet.</p></div>`}
      </section>`);
    on(el, 'click', '[data-range]', (e, b) => busy(b, '…', async () => {
      range = Number(b.dataset.range);
      data = await api(`/progress?days=${range}`);
      if (alive()) draw();
    }));
    $('#make', el).addEventListener('click', (e) => busy(e.currentTarget, 'Creating…', async () => {
      data.reports = (await api('/progress/weekly', { method: 'POST' })).reports;
      if (alive()) { draw(); toast('Report created and plan updated'); }
    }));
  }
  draw();
}
