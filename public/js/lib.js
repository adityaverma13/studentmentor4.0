// Small helpers. Everything placed into html`` is escaped unless it is itself html``.
class Safe {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);
const value = (v) => {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(value).join('');
  return escape(v);
};
export const html = (strings, ...values) => new Safe(strings.reduce((out, s, i) => out + s + (i < values.length ? value(values[i]) : ''), ''));
export const raw = (s) => new Safe(s);
export const set = (el, content) => { el.innerHTML = value(content); return el; };
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const on = (root, event, sel, fn) => $$(sel, root).forEach((el) => el.addEventListener(event, (e) => fn(e, el)));

export async function api(path, { method = 'GET', body, form } = {}) {
  const headers = { 'X-Requested-With': 'studymentor' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: form || (body !== undefined ? JSON.stringify(body) : undefined) });
  } catch {
    throw new Error('You seem to be offline. Check your connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path === '/me') return null;
    if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('signed-out'));
    const err = new Error(data.error || 'Something went wrong. Please try again.');
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

let toastTimer;
export function toast(message, kind = 'ok') {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = `show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, kind === 'error' ? 6500 : 3500);
}

/** Runs an action while showing progress on its button. Errors appear as a message. */
export async function busy(button, label, fn) {
  if (button?.disabled) return;
  const before = button?.innerHTML;
  if (button) {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.innerHTML = value(html`<span class="spinner"></span> ${label}`);
  }
  try {
    return await fn();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (button?.isConnected) {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.innerHTML = before;
    }
  }
}

export const formData = (form) => Object.fromEntries(new FormData(form));
export const niceDate = (d, opts = { day: 'numeric', month: 'short' }) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { ...opts, timeZone: 'UTC' });
export const niceTime = (t) => {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
export const duration = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`);
export const KIND = { learn: 'Learn', revise: 'Revise', practice: 'Practise' };

export const paragraphs = (text) => String(text).split(/\n\s*\n/).map((p) => html`<p class="pre">${p}</p>`);

/** A very small, safe Markdown subset for tutor replies. Text is escaped first. */
export function markdown(text) {
  const inline = (s) => escape(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const out = [];
  let list = null;
  let code = null;
  const close = () => { if (list) out.push(`</${list}>`); list = null; };
  for (const line of String(text).split('\n')) {
    if (line.trim().startsWith('```')) {
      close();
      if (code === null) code = [];
      else { out.push(`<pre>${escape(code.join('\n'))}</pre>`); code = null; }
      continue;
    }
    if (code !== null) { code.push(line); continue; }
    const bullet = line.match(/^\s*[-*]\s+(.*)/);
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)/);
    if (bullet || numbered) {
      const tag = bullet ? 'ul' : 'ol';
      if (list !== tag) { close(); out.push(tag === 'ol' ? `<ol start="${Number(numbered[1])}">` : '<ul>'); list = tag; }
      out.push(`<li>${inline(bullet ? bullet[1] : numbered[2])}</li>`);
    } else {
      close();
      if (line.trim()) out.push(`<p>${inline(line.replace(/^#+\s*/, ''))}</p>`);
    }
  }
  close();
  if (code !== null) out.push(`<pre>${escape(code.join('\n'))}</pre>`);
  return raw(out.join(''));
}

/* ---------- charts (plain SVG and HTML) ---------- */
export function ring(percent, label) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const p = percent ?? 0;
  return html`<figure class="ring">
    <svg viewBox="0 0 100 100" role="img" aria-label="${label}: ${percent === null ? 'no data yet' : `${p} percent`}">
      <circle cx="50" cy="50" r="${r}" class="ring-bg"/>
      <circle cx="50" cy="50" r="${r}" class="ring-fg" stroke-dasharray="${(c * p) / 100} ${c}" transform="rotate(-90 50 50)" style="opacity:${p ? 1 : 0}"/>
      <text x="50" y="56" text-anchor="middle">${percent === null ? '–' : `${p}%`}</text>
    </svg><figcaption>${label}</figcaption></figure>`;
}

export function barChart(data, { unit = 'min' } = {}) {
  const max = Math.max(30, ...data.map((d) => d.value));
  const step = data.length > 10 ? 5 : 1;
  return html`<div class="bars" role="img" aria-label="${data.map((d) => `${d.label}: ${d.value} ${unit}`).join(', ')}">
    ${data.map((d, i) => html`<div class="bar" title="${d.label}: ${d.value} ${unit}">
      <span class="bar-value">${data.length <= 10 && d.value ? d.value : ''}</span>
      <span class="bar-track"><i style="height:${(d.value / max) * 100}%"></i></span>
      <span class="bar-label">${(data.length - 1 - i) % step === 0 ? d.label : ''}</span></div>`)}
  </div>`;
}

export function lineChart(points, label) {
  if (!points.length) return '';
  const W = 320;
  const H = 150;
  const x = (i) => (points.length === 1 ? W / 2 : 30 + (i * (W - 44)) / (points.length - 1));
  const y = (v) => 12 + ((100 - v) / 100) * (H - 34);
  return html`<svg class="line" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}: ${points.map((p) => `${p.label} ${p.value} percent`).join(', ')}">
    ${[0, 50, 100].map((v) => html`<line x1="30" x2="${W - 8}" y1="${y(v)}" y2="${y(v)}"/><text x="2" y="${y(v) + 4}">${v}</text>`)}
    <polyline points="${points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')}"/>
    ${points.map((p, i) => html`<circle cx="${x(i)}" cy="${y(p.value)}" r="4"><title>${p.label}: ${p.value}%</title></circle>`)}
    <text x="${points.length === 1 ? W / 2 : 30}" y="${H - 4}" text-anchor="${points.length === 1 ? 'middle' : 'start'}">${points[0].label}</text>
    ${points.length > 1 ? html`<text x="${W - 8}" y="${H - 4}" text-anchor="end">${points.at(-1).label}</text>` : ''}
  </svg>`;
}

export const meter = (pct, tone = '') => html`<span class="meter ${tone}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></span>`;
export const tone = (pct) => (pct >= 70 ? 'good' : pct >= 50 ? 'mid' : 'low');
export const empty = (title, text, action) => html`<div class="card empty"><h2>${title}</h2><p>${text}</p>${action || ''}</div>`;
export const pageHead = (title, text, extra) => html`<header class="page-head"><div><h1>${title}</h1>${text ? html`<p>${text}</p>` : ''}</div>${extra || ''}</header>`;
export const loading = (text = 'Loading…') => html`<div class="loading"><span class="spinner"></span> ${text}</div>`;

export const brand = html`<span class="brand"><img src="/icons/icon.svg" alt="" width="30" height="30">StudyMentor</span>`;
