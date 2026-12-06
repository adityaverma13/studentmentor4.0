import { html, set, api, toast, $, loading, empty, brand } from './lib.js';
import { landing, privacy } from './pages/landing.js';
import { signup, login, forgot } from './pages/auth.js';
import { onboarding } from './pages/onboarding.js';
import { dashboard } from './pages/dashboard.js';
import { marks } from './pages/marks.js';
import { weakness } from './pages/weakness.js';
import { syllabus } from './pages/syllabus.js';
import { plan } from './pages/plan.js';
import { today } from './pages/today.js';
import { tutor } from './pages/tutor.js';
import { progress } from './pages/progress.js';
import { settings } from './pages/settings.js';

const PUBLIC = { '': landing, signup, login, forgot, privacy };
const PRIVATE = { dashboard, marks, weakness, syllabus, plan, today, tutor, progress, settings, onboarding };
const NAV = [
  ['dashboard', 'Dashboard', 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z'],
  ['today', "Today's task", 'M5 12.5l4.5 4.5L19 7.5'],
  ['tutor', 'AI tutor', 'M4 5h16v11H9l-5 4z'],
  ['progress', 'Progress', 'M5 20v-7M12 20V5M19 20v-11'],
  ['marks', 'Marksheet analyzer', 'M6 3h9l4 4v14H6zM9 12h7M9 16h7'],
  ['weakness', 'Weakness analysis', 'M10.5 4a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13zM15.500 15.500L21 21'],
  ['syllabus', 'Syllabus analyzer', 'M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z'],
  ['plan', 'My study plan', 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5'],
  ['settings', 'Settings', 'M4 7h16M4 17h16M9 4v6M15 14v6'],
];
const MOBILE = ['dashboard', 'today', 'tutor', 'progress'];

export const state = { user: null, ai: true };
const root = document.getElementById('app');

export function navigate(to) {
  if (location.hash === `#/${to}`) render();
  else location.hash = `#/${to}`;
}
export async function signedIn(user) {
  state.user = user;
  state.ai = (await api('/status')).ai;
}
export async function signOut() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) {
      await api('/notifications/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {});
      await sub.unsubscribe();
    }
    await api('/auth/logout', { method: 'POST' });
    state.user = null;
    navigate('');
  } catch (err) {
    toast(err.message, 'error');
  }
}

const icon = (d) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const link = ([id, label, d], current) => html`<a href="#/${id}" ${id === current ? html`aria-current="page"` : ''}>${icon(d)}<span>${label}</span></a>`;

function shell(route) {
  set(root, html`<div class="shell">
    <aside class="side">
      <a href="#/dashboard">${brand}</a>
      <nav aria-label="Main">${NAV.map((n) => link(n, route))}</nav>
      <button class="btn quiet" id="signout">Sign out</button>
    </aside>
    <header class="topbar"><a href="#/dashboard">${brand}</a></header>
    <main id="main" tabindex="-1">${state.ai ? '' : html`<p class="notice">AI features are switched off because the site has no AI key yet. Accounts, manual marks and settings still work.</p>`}<div id="view"></div></main>
    <nav class="tabs" aria-label="Quick navigation">
      ${MOBILE.map((id) => link(NAV.find((n) => n[0] === id).map((v, i) => (i === 1 ? { dashboard: 'Home', today: 'Today', tutor: 'Tutor', progress: 'Progress' }[id] : v)), route))}
      <button id="more" aria-expanded="false" aria-controls="drawer">${icon('M4 7h16M4 12h16M4 17h16')}<span>More</span></button>
    </nav>
    <div class="drawer" id="drawer" hidden>
      <nav aria-label="More pages">${NAV.filter((n) => !MOBILE.includes(n[0])).map((n) => link(n, route))}<button class="btn quiet" id="signout2">Sign out</button></nav>
    </div>
  </div>`);
  $('#signout').addEventListener('click', signOut);
  $('#signout2').addEventListener('click', signOut);
  $('#more').addEventListener('click', () => {
    const drawer = $('#drawer');
    drawer.hidden = !drawer.hidden;
    $('#more').setAttribute('aria-expanded', String(!drawer.hidden));
  });
  $('#drawer').addEventListener('click', (e) => { if (e.target.id === 'drawer') e.target.hidden = true; });
}

let renderId = 0;
async function render() {
  const id = ++renderId;
  window.dispatchEvent(new Event('page-leave'));
  const hash = location.hash;
  if (hash && !hash.startsWith('#/')) return; // in-page anchors such as the skip link
  const route = hash.slice(2).split('?')[0];

  if (route in PUBLIC) {
    if (state.user && ['', 'login', 'signup'].includes(route)) return navigate(state.user.profile ? 'dashboard' : 'onboarding');
    const view = document.createElement('div');
    root.replaceChildren(view);
    PUBLIC[route](view);
  } else if (route in PRIVATE) {
    if (!state.user) return navigate('login');
    if (!state.user.profile && route !== 'onboarding') return navigate('onboarding');
    let view;
    if (route === 'onboarding') {
      view = document.createElement('div');
      root.replaceChildren(view);
    } else {
      shell(route);
      view = $('#view');
    }
    set(view, loading());
    try {
      await PRIVATE[route](view, () => id === renderId);
    } catch (err) {
      if (id !== renderId) return;
      set(view, empty('This page could not load', err.message, html`<button class="btn" id="retry">Try again</button>`));
      $('#retry', view)?.addEventListener('click', render);
    }
  } else return navigate('');

  document.title = `${NAV.find((n) => n[0] === route)?.[1] || 'AI study mentor'} | StudyMentor`;
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', render);
window.addEventListener('signed-out', () => {
  if (!state.user) return;
  state.user = null;
  toast('Your session ended. Please sign in again.', 'error');
  navigate('login');
});

(async function start() {
  try {
    const me = await api('/me');
    if (me) Object.assign(state, me);
  } catch (err) {
    toast(err.message, 'error');
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  render();
})();
