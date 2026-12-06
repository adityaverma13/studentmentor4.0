import { html, set, api, busy, toast, $, on, niceDate, niceTime, duration, empty, pageHead, KIND } from '../lib.js';

const STATUS = { done: 'Done', missed: 'Missed, moved forward', active: 'In progress', checking: 'Waiting for check', pending: '' };
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const clock = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export async function plan(el, alive) {
  let data = await api('/plan');
  if (!alive()) return;
  let day = data.today;

  function draw() {
    const dates = [...new Set([data.today, ...data.tasks.filter((t) => t.date >= data.today).map((t) => t.date)])];
    if (!dates.includes(day)) day = data.today;
    const list = data.tasks.filter((t) => t.date === day);
    const missed = data.tasks.filter((t) => t.status === 'missed').length;
    const rows = [];
    list.forEach((t, i) => {
      const prev = list[i - 1];
      if (prev && prev.status === 'pending' && t.status === 'pending') {
        const gap = minutes(t.start_time) - minutes(prev.start_time) - prev.minutes;
        if (gap > 0 && gap <= 30) rows.push(html`<li class="slot rest"><time>${niceTime(clock(minutes(prev.start_time) + prev.minutes))}</time><span>Break, ${gap} min</span></li>`);
      }
      rows.push(html`<li class="slot ${t.status}"><time>${niceTime(t.start_time)}</time>
        <div><strong>${t.subject}: ${t.topic}</strong><span class="muted small">${KIND[t.kind]}, ${duration(t.minutes)}${STATUS[t.status] ? `. ${STATUS[t.status]}` : ''}</span></div>
        ${t.status === 'pending' ? html`<label class="remind">Remind at<input type="time" data-reminder="${t.id}" value="${t.reminder_time || t.start_time}"></label>` : ''}</li>`);
    });
    set(el, html`${pageHead('My study plan', 'Built around your school hours, sleep and preferred time.', html`<button class="btn quiet" id="rebuild">Rebuild plan</button>`)}
      ${!data.tasks.length ? empty('No study plan yet', 'Add your syllabus and your timetable is created automatically. If you already have, check your exam date and study days in Settings.', html`<a class="btn" href="#/syllabus">Add syllabus</a>`) : html`
      ${missed ? html`<p class="notice">Missed work is moved into upcoming days automatically. No need to catch up all at once.</p>` : ''}
      <div class="days" role="group" aria-label="Choose a day">${dates.map((d) => html`<button data-day="${d}" aria-pressed="${d === day}"><span>${d === data.today ? 'Today' : niceDate(d, { weekday: 'short' })}</span><strong>${niceDate(d)}</strong></button>`)}</div>
      <section class="card">${rows.length ? html`<ol class="timeline">${rows}</ol>` : html`<p class="muted">Nothing is planned for this day. It may not be one of your study days, or there may be no time left in it. <a href="#/settings">Check your routine</a></p>`}</section>
      <p class="muted small">The plan covers up to 14 days and changes after each check-in. You study one task at a time on <a href="#/today">Today's task</a>.</p>`}`);
    on(el, 'click', '[data-day]', (e, b) => { day = b.dataset.day; draw(); });
    on(el, 'change', '[data-reminder]', async (e, input) => {
      try {
        const res = await api(`/tasks/${input.dataset.reminder}/reminder`, { method: 'PUT', body: { time: input.value || null } });
        data.tasks.find((t) => t.id === res.task.id).reminder_time = res.task.reminder_time;
        toast('Reminder time saved');
      } catch (err) { toast(err.message, 'error'); }
    });
    $('#rebuild', el).addEventListener('click', (e) => busy(e.currentTarget, 'Rebuilding…', async () => {
      await api('/plan/rebuild', { method: 'POST' });
      data = await api('/plan');
      if (alive()) { draw(); toast('Plan rebuilt'); }
    }));
  }
  draw();
}
