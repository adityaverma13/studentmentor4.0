import { html, set, api, busy, $, on, pageHead, loading } from '../lib.js';

export async function weakness(el, alive) {
  let data = await api('/interview');
  if (!alive()) return;

  function send(button, answer) {
    busy(button, 'Thinking…', async () => {
      const res = await api('/interview/next', { method: 'POST', body: { answer } });
      if (alive()) { data = res; draw(); }
    });
  }

  function draw() {
    const s = data.summary;
    const open = !s && data.messages.at(-1)?.role === 'mentor' ? data.messages.at(-1) : null;
    const count = data.messages.filter((m) => m.role === 'mentor').length;
    let body;
    if (s) {
      body = html`<section class="card prose"><h2>What your mentor understood</h2><p>${s.overview}</p>
        <h3>Likely reasons and what helps</h3><ul>${s.reasons.map((r) => html`<li><strong>${r.reason}</strong> ${r.what_helps}</li>`)}</ul>
        <h3>Your study strategy</h3><ul>${s.strategy.map((x) => html`<li>${x}</li>`)}</ul>
        ${s.hard_chapters.length ? html`<p><strong>Chapters you find hard:</strong> ${s.hard_chapters.join(', ')}</p>` : ''}
        <div class="row"><a class="btn big" href="#/syllabus">Next: add your syllabus</a><button class="btn quiet" id="restart">Start again</button></div></section>`;
    } else if (open) {
      body = html`<section class="card question">
        <p class="muted small">Question ${count}</p>
        ${open.reply ? html`<p class="muted">${open.reply}</p>` : ''}
        <h2>${open.text}</h2>
        ${open.options.length ? html`<div class="choices">${open.options.map((o) => html`<button class="choice" data-option="${o}">${o}</button>`)}</div>` : ''}
        <form id="answer"><label class="field">${open.options.length ? 'Or answer in your own words' : 'Your answer'}<textarea name="text" rows="2" maxlength="600"></textarea></label><button class="btn" type="submit">Send answer</button></form>
      </section>
      <button class="btn quiet" id="restart">Start again</button>`;
    } else {
      body = html`<section class="card question"><h2>${count ? 'Continue your chat' : "Let's find out what makes studying hard"}</h2>
        <p>Your mentor asks 5 to 8 short questions. There are no wrong answers.</p><button class="btn big" id="start">${count ? 'Continue' : 'Start the questions'}</button></section>`;
    }
    set(el, html`${pageHead('Weakness analysis', 'A friendly chat to find the real reasons behind difficult subjects.')}<div class="narrow">${body}</div>`);
    $('#start', el)?.addEventListener('click', (e) => send(e.currentTarget));
    on(el, 'click', '[data-option]', (e, b) => send(b, b.dataset.option));
    $('#answer', el)?.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = e.target.elements.text.value.trim();
      if (text) send($('[type=submit]', e.target), text);
    });
    $('#restart', el)?.addEventListener('click', async (e) => {
      if (!confirm('Clear your answers and start again?')) return;
      busy(e.currentTarget, 'Clearing…', async () => { data = await api('/interview', { method: 'DELETE' }); draw(); });
    });
  }
  draw();
}
