import { html, set, api, busy, toast, $, $$, on, lineChart, meter, tone, niceDate, pageHead } from '../lib.js';
import { state } from '../app.js';

const blankRow = (m = {}) => html`<tr data-topics="${JSON.stringify(m.topics || [])}">
  <td><input aria-label="Subject" data-f="subject" list="subject-list" value="${m.subject || ''}" maxlength="50"></td>
  <td><input aria-label="Marks scored" data-f="obtained" type="number" step="any" min="0" value="${m.obtained ?? ''}"></td>
  <td><input aria-label="Maximum marks" data-f="max" type="number" step="any" min="1" value="${m.max ?? 100}"></td>
  <td><button type="button" class="icon-btn" data-remove aria-label="Remove subject">×</button></td></tr>`;

const draftForm = (d, i) => html`<form class="card draft" data-draft="${i}">
  <div class="grid two"><label class="field">Exam name<input name="name" value="${d.name || ''}" required maxlength="100" placeholder="For example, Half-yearly exam"></label>
  <label class="field">Exam date<input name="date" type="date" value="${d.date || ''}" required></label></div>
  ${d.unclear?.length ? html`<p class="notice warn">Check these on your marksheet: ${d.unclear.join('; ')}</p>` : ''}
  <div class="table-wrap"><table class="entry"><thead><tr><th>Subject</th><th>Scored</th><th>Out of</th><th></th></tr></thead><tbody>${d.marks.map(blankRow)}</tbody></table></div>
  ${d.marks.some((m) => m.topics?.length) ? html`<p class="muted small">Topic marks found for ${d.marks.filter((m) => m.topics?.length).map((m) => m.subject).join(', ')} will be saved too.</p>` : ''}
  <div class="row between"><button type="button" class="btn quiet" data-add-row>Add subject</button>
  <div class="row"><button type="button" class="btn quiet" data-discard>Discard</button><button class="btn" type="submit">Save these marks</button></div></div></form>`;

export async function marks(el, alive) {
  let data = await api('/marks');
  let drafts = [];
  if (!alive()) return;

  function draw() {
    const a = data.analysis;
    set(el, html`${pageHead('Marksheet analyzer', 'Upload a marksheet or type your marks. You always check them before saving.')}
      <datalist id="subject-list">${state.user.profile.subjects.map((s) => html`<option value="${s}">`)}</datalist>
      ${drafts.length ? html`<p class="notice">Compare each number with your marksheet, correct any mistakes, then save.</p><div class="stack">${drafts.map(draftForm)}</div>`
    : html`<section class="card"><form id="upload">
        <label class="drop">Choose marksheet files<span>PDF, JPG or PNG, up to 5 files, 8 MB each (photos 5 MB)</span>
          <input type="file" name="files" accept=".pdf,.jpg,.jpeg,.png" multiple required></label>
        <p class="muted small">Tip: cover your roll number and address. Files are read by AI and not saved by StudyMentor.</p>
        <div class="row"><button class="btn" type="submit">Read my marksheet</button><button class="btn quiet" type="button" id="manual">Type marks instead</button></div>
      </form></section>`}
      ${a ? html`
        <section class="section-block"><h2>Your latest results</h2>
          <div class="grid two">
            <div class="card"><ul class="subjects">${a.subjects.map((s) => html`<li><div class="row between"><span><strong>${s.subject}</strong> ${s.latest.obtained}/${s.latest.max}</span><span class="tag ${tone(s.latest.pct)}">${s.level}</span></div>
              ${meter(s.latest.pct, tone(s.latest.pct))}
              <p class="muted small">${s.latest.pct}% in ${s.latest.exam}${s.change !== null ? `, ${s.change > 0 ? 'up' : s.change < 0 ? 'down' : 'no change,'} ${Math.abs(s.change)} points from ${s.history.at(-2).exam}` : ''}${s.weakTopics.length ? `. Topics to improve: ${s.weakTopics.join(', ')}` : ''}</p></li>`)}</ul></div>
            <div class="stack">
              <div class="card"><dl class="facts"><dt>Focus first</dt><dd>${a.weakest.join(', ')}</dd><dt>Strongest</dt><dd>${a.strongest.join(', ')}</dd><dt>Slipping</dt><dd>${a.declining.length ? a.declining.join(', ') : data.exams.length > 1 ? 'No subject dropped by 5 points or more' : 'Add another exam to check'}</dd><dt>Average of subjects</dt><dd>${a.average}%</dd></dl></div>
              <div class="card"><h3>Mentor's report</h3>
                ${data.report ? html`<p>${data.report.summary}</p><p>${data.report.strengths}</p>${data.report.focus.map((f) => html`<h4>${f.subject}</h4><p>${f.why}</p><p><strong>First step:</strong> ${f.first_step}</p>`)}<p class="muted small">Written by AI from the marks above. Different exams can differ in difficulty.</p>`
      : html`<p class="muted">Get a plain explanation of where to focus.</p><button class="btn" id="report">Write my report</button>`}
              </div>
              <a class="btn big" href="#/weakness">Next: talk to your mentor</a>
            </div>
          </div></section>
        ${a.subjects.some((s) => s.history.length > 1) ? html`<section class="section-block"><h2>Across exams</h2><div class="grid three">${a.subjects.filter((s) => s.history.length > 1).map((s) => html`<div class="card"><h3>${s.subject}</h3>${lineChart(s.history.map((h) => ({ label: niceDate(h.date, { month: 'short', year: '2-digit' }), value: h.pct })), s.subject)}</div>`)}</div></section>` : ''}
        <section class="section-block"><h2>Saved exams</h2><ul class="list card">${data.exams.map((e) => html`<li class="row between"><span><strong>${e.name}</strong> <span class="muted">${niceDate(e.exam_date, { day: 'numeric', month: 'short', year: 'numeric' })}, ${e.marks.length} subjects</span></span><button class="btn quiet danger" data-delete="${e.id}">Delete</button></li>`)}</ul></section>` : ''}`);
    wire();
  }

  function wire() {
    $('#upload', el)?.addEventListener('submit', (e) => {
      e.preventDefault();
      const form = e.target;
      if (!form.files.files.length) return toast('Choose a file first', 'error');
      busy($('[type=submit]', form), 'Reading… this can take a minute', async () => {
        const res = await api('/marks/extract', { method: 'POST', form: new FormData(form) });
        if (!alive()) return;
        drafts = res.drafts;
        draw();
      });
    });
    $('#manual', el)?.addEventListener('click', () => {
      drafts = [{ name: '', date: '', marks: state.user.profile.subjects.map((subject) => ({ subject })) }];
      draw();
    });
    $$('[data-draft]', el).forEach((form) => {
      const index = Number(form.dataset.draft);
      form.addEventListener('click', (e) => {
        if (e.target.matches('[data-remove]')) e.target.closest('tr').remove();
        if (e.target.matches('[data-add-row]')) {
          const holder = document.createElement('tbody');
          set(holder, blankRow());
          $('tbody', form).append(holder.firstElementChild);
        }
        if (e.target.matches('[data-discard]')) { keepOthers(); drafts.splice(index, 1); draw(); }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const body = readDraft(form);
        busy($('[type=submit]', form), 'Saving…', async () => {
          const res = await api('/marks/exams', { method: 'POST', body });
          if (!alive()) return;
          keepOthers();
          drafts.splice(index, 1);
          data = res;
          toast('Marks saved');
          draw();
        });
      });
    });
    $('#report', el)?.addEventListener('click', (e) => busy(e.currentTarget, 'Writing…', async () => {
      const res = await api('/marks/report', { method: 'POST' });
      if (alive()) { keepOthers(); data = res; draw(); }
    }));
    on(el, 'click', '[data-delete]', (e, b) => {
      if (!confirm('Delete this exam and its marks?')) return;
      busy(b, 'Deleting…', async () => { data = await api(`/marks/exams/${b.dataset.delete}`, { method: 'DELETE' }); draw(); });
    });
  }

  const readDraft = (form) => ({
    name: form.elements.name.value, date: form.elements.date.value,
    marks: $$('tbody tr', form).map((tr) => ({
      subject: $('[data-f=subject]', tr).value, obtained: $('[data-f=obtained]', tr).value, max: $('[data-f=max]', tr).value,
      topics: JSON.parse(tr.dataset.topics || '[]'),
    })).filter((m) => m.obtained !== ''),
  });
  // Keeps unsaved edits when the page redraws.
  function keepOthers() {
    $$('[data-draft]', el).forEach((form) => {
      const i = Number(form.dataset.draft);
      drafts[i] = { ...drafts[i], ...readDraft(form), marks: $$('tbody tr', form).map((tr) => ({
        subject: $('[data-f=subject]', tr).value, obtained: $('[data-f=obtained]', tr).value, max: $('[data-f=max]', tr).value, topics: JSON.parse(tr.dataset.topics || '[]') })) };
    });
  }
  draw();
}
