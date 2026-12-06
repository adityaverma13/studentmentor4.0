import { html, set, api, busy, toast, $, on, markdown, pageHead } from '../lib.js';

export async function tutor(el, alive) {
  let { messages } = await api('/tutor');
  if (!alive()) return;
  let pending = null;
  let draft = '';

  function draw() {
    const all = pending ? [...messages, { role: 'user', content: pending }] : messages;
    set(el, html`<div class="chat-page">${pageHead('AI tutor', 'Knows your class, syllabus and progress. It can make mistakes, so check important facts.', messages.length ? html`<button class="btn quiet" id="clear">Clear chat</button>` : '')}
      <div class="chat" aria-live="polite">
        ${all.length ? all.map((m) => html`<div class="bubble ${m.role}"><span class="sr">${m.role === 'user' ? 'You' : 'Tutor'}: </span>${markdown(m.content)}</div>`)
    : html`<div class="chat-empty"><h2>What would you like help with?</h2></div>`}
        ${pending ? html`<div class="bubble assistant typing"><span class="spinner"></span> Thinking…</div>` : ''}
      </div>
      <div class="composer">
        <div class="chips">${['Explain my current topic simply', 'Give me 3 practice questions', 'Help me revise a weak subject', 'I need some motivation'].map((s) => html`<button class="filter" data-suggest="${s}" ${pending ? 'disabled' : ''}>${s}</button>`)}</div>
        <form><textarea name="message" rows="1" maxlength="3000" placeholder="Ask a study question" aria-label="Your message">${draft}</textarea><button class="btn" type="submit" ${pending ? 'disabled' : ''}>Send</button></form>
      </div></div>`);
    const form = $('form', el);
    const input = form.elements.message;
    const send = async (text) => {
      if (!text || pending) return;
      pending = text;
      draft = '';
      draw();
      try {
        messages = (await api('/tutor', { method: 'POST', body: { message: text } })).messages;
      } catch (err) {
        draft = text; // keep the question so it can be sent again
        pending = null;
        if (alive()) { draw(); toast(err.message, 'error'); }
        return;
      }
      pending = null;
      if (alive()) draw();
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); send(input.value.trim()); });
    input.addEventListener('input', () => { draft = input.value; });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(input.value.trim()); } });
    on(el, 'click', '[data-suggest]', (e, b) => send(b.dataset.suggest));
    $('#clear', el)?.addEventListener('click', (e) => {
      if (!confirm('Delete this chat history?')) return;
      busy(e.currentTarget, 'Clearing…', async () => { messages = (await api('/tutor', { method: 'DELETE' })).messages; draw(); });
    });
    const chat = $('.chat', el);
    chat.scrollTop = chat.scrollHeight;
  }
  draw();
}
