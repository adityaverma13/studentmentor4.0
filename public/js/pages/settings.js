import { html, set, api, busy, toast, formData, $, pageHead } from '../lib.js';
import { state, navigate, signOut } from '../app.js';
import { profileSections, wireSubjects, readProfileForm } from '../profile-form.js';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const keyBytes = (key) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (key.length % 4)) % 4)), (c) => c.charCodeAt(0));
const current = async () => (supported() ? (await navigator.serviceWorker.ready).pushManager.getSubscription() : null);

/** Asks permission only when the student presses the button. */
async function enableDevice() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked. Allow them in your browser settings for this site.');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await api('/notifications/key');
  let sub = await reg.pushManager.getSubscription();
  const wanted = keyBytes(publicKey);
  if (sub && String(new Uint8Array(sub.options.applicationServerKey || [])) !== String(wanted)) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
  await api('/notifications/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
}

export async function settings(el, alive) {
  let device = supported() && Notification.permission === 'granted' ? await current().catch(() => null) : null;
  if (!alive()) return;

  function draw() {
    const p = state.user.profile;
    const n = p.notifications;
    const toggle = (name, label) => html`<label class="check"><input type="checkbox" name="${name}" ${n[name] ? 'checked' : ''}> ${label}</label>`;
    set(el, html`${pageHead('Settings', state.user.email, html`<button class="btn quiet" id="out">Sign out</button>`)}
      <div class="narrow stack">
      <section class="card"><h2>Notifications</h2>
        ${supported() ? html`<p>This device: <strong>${device ? 'notifications are on' : 'notifications are off'}</strong></p>
          <div class="row wrap-row">${device ? html`<button class="btn quiet" id="test">Send a test</button><button class="btn quiet" id="device-off">Turn off on this device</button>` : html`<button class="btn" id="device-on">Turn on notifications</button>`}</div>`
      : html`<p class="notice warn">This browser can't receive push notifications here. On iPhone or iPad, add this site to your Home Screen, then open it from there (iOS 16.4 or later). The site must use https.</p>`}
        <form id="prefs">
          ${toggle('enabled', 'Send me study reminders (main switch)')}
          <fieldset><legend>Which reminders</legend>
            ${toggle('session', 'When a study session starts')}${toggle('upcoming', 'Before an upcoming session')}${toggle('pending', 'When a task is still pending')}${toggle('revision', 'Revision reminders')}${toggle('goal', "My daily study goal")}</fieldset>
          <div class="grid three"><label class="field">Early reminder (minutes before)<input type="number" name="lead_minutes" min="5" max="60" value="${n.lead_minutes}"></label>
          <label class="field">Daily goal time<input type="time" name="goal_time" value="${n.goal_time}"></label>
          <label class="field">Revision reminder time<input type="time" name="revision_time" value="${n.revision_time}"></label></div>
          <button class="btn" type="submit">Save notification settings</button></form>
        <p class="muted small">Reminders are sent by the server, so the site can be closed. Delivery depends on your browser, battery settings and internet. Set a time for one task in <a href="#/plan">My study plan</a>.</p>
      </section>
      <section class="card"><h2>Profile and study preferences</h2><form id="profile" novalidate>
        <label class="field">Your name<input name="name" value="${state.user.name}" maxlength="60" required></label>
        ${profileSections(p).map((s) => html`<h3>${s.title}</h3>${s.body}`)}
        <p class="form-error" role="alert"></p><button class="btn" type="submit">Save profile</button></form></section>
      <section class="card"><h2>Change password</h2><form id="password">
        <label class="field">Current password<input type="password" name="current" autocomplete="current-password" required></label>
        <label class="field">New password<input type="password" name="password" autocomplete="new-password" minlength="8" required></label>
        <button class="btn" type="submit">Change password</button></form></section>
      <section class="card"><h2>Your data</h2><p><a class="btn quiet" href="/api/auth/export" download>Download my data</a></p>
        <details><summary>Delete my account</summary><form id="delete"><p>This permanently removes your account and study records.</p>
          <label class="field">Enter your password to confirm<input type="password" name="password" autocomplete="current-password" required></label>
          <button class="btn danger-fill" type="submit">Delete my account</button></form></details></section>
      </div>`);
    wire();
  }

  const savePrefs = async (form, enabled) => {
    const f = new FormData(form);
    const body = { lead_minutes: f.get('lead_minutes'), goal_time: f.get('goal_time'), revision_time: f.get('revision_time') };
    for (const k of ['enabled', 'session', 'upcoming', 'pending', 'revision', 'goal']) body[k] = f.has(k);
    if (enabled !== undefined) body.enabled = enabled;
    state.user = (await api('/profile/notifications', { method: 'PUT', body })).user;
  };
  const onSubmit = (id, label, fn) => $(id, el).addEventListener('submit', (e) => {
    e.preventDefault();
    if (!e.target.checkValidity()) return e.target.reportValidity();
    busy($('[type=submit]', e.target), label, () => fn(e.target));
  });

  function wire() {
    $('#out', el).addEventListener('click', signOut);
    $('#device-on', el)?.addEventListener('click', (e) => busy(e.currentTarget, 'Turning on…', async () => {
      await enableDevice();
      await savePrefs($('#prefs', el), true);
      device = await current();
      draw();
      toast('Notifications are on');
    }));
    $('#device-off', el)?.addEventListener('click', (e) => busy(e.currentTarget, 'Turning off…', async () => {
      await api('/notifications/unsubscribe', { method: 'POST', body: { endpoint: device.endpoint } });
      await device.unsubscribe();
      device = null;
      draw();
    }));
    $('#test', el)?.addEventListener('click', (e) => busy(e.currentTarget, 'Sending…', async () => {
      await enableDevice();
      await api('/notifications/test', { method: 'POST' });
      toast('Test sent');
    }));
    onSubmit('#prefs', 'Saving…', async (form) => { await savePrefs(form); toast('Notification settings saved'); });
    wireSubjects($('#profile', el));
    onSubmit('#profile', 'Saving…', async (form) => {
      try {
        state.user = (await api('/profile', { method: 'PUT', body: readProfileForm(form) })).user;
        $('.form-error', form).textContent = '';
        toast('Profile saved and plan updated');
      } catch (err) { $('.form-error', form).textContent = err.message; throw err; }
    });
    onSubmit('#password', 'Changing…', async (form) => { await api('/auth/change-password', { method: 'POST', body: formData(form) }); form.reset(); toast('Password changed'); });
    onSubmit('#delete', 'Deleting…', async (form) => {
      await api('/auth/delete-account', { method: 'POST', body: formData(form) });
      state.user = null;
      toast('Your account was deleted');
      navigate('');
    });
  }
  draw();
}
