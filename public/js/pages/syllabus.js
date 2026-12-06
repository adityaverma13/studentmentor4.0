import { html, set, api, busy, toast, $, $$, on, duration, niceDate, pageHead } from '../lib.js';
import { state } from '../app.js';

const EVIDENCE = {
  past_papers: ['Seen in your uploaded papers', 'good'],
  syllabus: ['From your syllabus', 'info'],
  ai_suggestion: ['AI suggestion, check your syllabus', 'mid'],
};

const topicCard = (t) => {
  const i = t.info;
  const [label, cls] = EVIDENCE[i.evidence] || EVIDENCE.ai_suggestion;
  const flags = [i.fundamental && 'Learn this first', i.quick_revision && 'Quick revision', i.needs_practice && 'Needs practice'].filter(Boolean);
  return html`<details class="topic" data-subject="${t.subject}" data-flags="${[i.fundamental && 'fundamental', i.quick_revision && 'quick', i.needs_practice && 'practice'].filter(Boolean).join(' ')}">
    <summary><span class="topic-title"><strong>${t.name}</strong><span class="muted small">${t.subject}, ${t.chapter}</span></span>
      <span class="tag priority-${t.priority.toLowerCase()}">${t.priority} priority</span></summary>
    <div class="topic-body">
      <p>${i.why}</p>
      <p class="row wrap-row"><span class="tag ${cls}">${label}</span>${flags.map((f) => html`<span class="tag">${f}</span>`)}<span class="tag">About ${duration(t.minutes)}</span>${t.mastery !== null ? html`<span class="tag">Understanding ${t.mastery}%</span>` : ''}</p>
      ${i.evidence_note ? html`<p class="muted small">${i.evidence_note}</p>` : ''}
      <h4>Learning material (AI recommended)</h4><ul>${i.materials.map((m) => html`<li>${m}</li>`)}</ul>
      <h4>Practice questions (written by AI)</h4><ol>${i.practice_questions.map((q) => html`<li>${q}</li>`)}</ol>
      ${i.question_types.length ? html`<h4>${i.from_papers ? 'Question types (AI reading of your papers and syllabus)' : 'Question formats worth practising (AI suggestion)'}</h4><ul>${i.question_types.map((q) => html`<li>${q}</li>`)}</ul>` : ''}
    </div></details>`;
};

export async function syllabus(el, alive) {
  let data = await api('/syllabus');
  if (!alive()) return;
  const p = state.user.profile;
  let showForm = !data.topics.length;
  let filter = '';

  function draw() {
    const subjects = [...new Set(data.topics.map((t) => t.subject))];
    set(el, html`${pageHead('Syllabus analyzer', 'Find the topics that deserve your time first.', data.topics.length && !showForm ? html`<button class="btn quiet" id="update">Add or update syllabus</button>` : '')}
      <p class="notice">Priorities are recommendations based on the syllabus and exam information available, plus your results. No topic or question is guaranteed to appear in an exam.</p>
      ${showForm ? html`<form class="card" id="analyze">
        <fieldset><legend>How would you like to add your syllabus?</legend><div class="pills">
          <label class="pill"><input type="radio" name="mode" value="upload" checked><span>Upload or paste it (recommended)</span></label>
          <label class="pill"><input type="radio" name="mode" value="select"><span>Use my class and board</span></label></div></fieldset>
        <div id="upload-fields">
          <label class="drop">Syllabus files<span>PDF, JPG or PNG, up to 3 files</span><input type="file" name="syllabus" accept=".pdf,.jpg,.jpeg,.png" multiple></label>
          <label class="field">Or paste the syllabus text<textarea name="text" rows="4" maxlength="15000"></textarea></label></div>
        <p id="select-note" class="notice warn" hidden>Without your syllabus file, the topic list is an AI suggestion for ${p.grade}, ${p.board}. It is not verified, so check it against the official current syllabus.</p>
        <label class="drop">Previous-year or sample papers (optional)<span>Up to 3 files. Without papers, no exam patterns are claimed. All files together: under 18 MB.</span><input type="file" name="papers" accept=".pdf,.jpg,.jpeg,.png" multiple></label>
        <label class="field">Examination<input name="exam_name" maxlength="100" placeholder="For example, Annual examination"></label>
        <fieldset><legend>Subjects in this upload (up to 6 at a time works best)</legend><div class="pills">${p.subjects.map((s, i) => html`<label class="pill"><input type="checkbox" name="pick" value="${s}" ${i < 6 ? 'checked' : ''}><span>${s}</span></label>`)}</div></fieldset>
        <div class="row"><button class="btn big" type="submit">Find important topics</button>${data.topics.length ? html`<button type="button" class="btn quiet" id="cancel">Cancel</button>` : ''}</div>
        <p class="muted small">This can take a few minutes. Analysing a subject again replaces its topics and keeps progress for topics with the same name.</p>
      </form>` : ''}
      ${data.topics.length ? html`
        <section class="section-block">
          <div class="row between wrap-row"><h2>${data.topics.length} topics, highest priority first</h2><a class="btn" href="#/plan">See my study plan</a></div>
          <p class="muted">${data.meta?.source === 'upload' ? 'Last analysis used your syllabus' : 'Last analysis used an AI-suggested outline'}${data.meta?.has_papers ? ' and your uploaded papers (not independently verified)' : ''}, ${data.meta ? niceDate(data.meta.created_at.slice(0, 10)) : ''}. ${data.meta?.note || ''}</p>
          <div class="chips" role="group" aria-label="Filter topics">
            ${[['', 'All'], ...subjects.map((s) => [`subject:${s}`, s]), ['flag:fundamental', 'Learn first'], ['flag:quick', 'Quick revision'], ['flag:practice', 'Needs practice']].map(([v, l]) => html`<button class="filter" data-filter="${v}" aria-pressed="${v === filter}">${l}</button>`)}
          </div>
          <div class="topics">${data.topics.map(topicCard)}</div>
        </section>` : ''}`);
    wire();
    apply();
  }

  function apply() {
    const [type, v] = [filter.slice(0, filter.indexOf(':')), filter.slice(filter.indexOf(':') + 1)];
    $$('.topic', el).forEach((d) => { d.hidden = filter !== '' && (type === 'subject' ? d.dataset.subject !== v : !d.dataset.flags.split(' ').includes(v)); });
    $$('.filter', el).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)));
  }

  function wire() {
    $('#update', el)?.addEventListener('click', () => { showForm = true; draw(); });
    $('#cancel', el)?.addEventListener('click', () => { showForm = false; draw(); });
    on(el, 'click', '.filter', (e, b) => { filter = b.dataset.filter; apply(); });
    on(el, 'change', 'input[name=mode]', (e, input) => {
      $('#upload-fields', el).hidden = input.value !== 'upload';
      $('#select-note', el).hidden = input.value !== 'select';
    });
    $('#analyze', el)?.addEventListener('submit', (e) => {
      e.preventDefault();
      const form = e.target;
      const body = new FormData(form);
      const picks = body.getAll('pick');
      if (!picks.length) return toast('Choose at least one subject', 'error');
      body.delete('pick');
      body.set('subjects', picks.join('|'));
      if (body.get('mode') === 'select') { body.delete('syllabus'); body.delete('text'); }
      busy($('[type=submit]', form), 'Analysing… keep this page open', async () => {
        const res = await api('/syllabus/analyze', { method: 'POST', form: body });
        if (!alive()) return;
        data = res;
        showForm = false;
        filter = '';
        toast('Topics ready. Your study plan is updated.');
        draw();
      });
    });
  }
  draw();
}
