import { brand, html, set, api, busy, formData, $, toast } from '../lib.js';
import { navigate, signedIn } from '../app.js';

function frame(el, content) {
  set(el, html`<main id="main" class="auth">
    <div class="auth-side"><a href="#/">${brand}</a><div><h2>One student. One AI mentor. One task at a time.</h2><p>Your plan, progress and tutor stay in your own private account.</p></div></div>
    <div class="auth-main"><a class="auth-home" href="#/">${brand}</a><div class="auth-box">${content}</div></div>
  </main>`);
}
const switcher = (active) => html`<nav class="segment" aria-label="Sign in or sign up">
  <a href="#/login" ${active === 'login' ? html`aria-current="page"` : ''}>Sign in</a>
  <a href="#/signup" ${active === 'signup' ? html`aria-current="page"` : ''}>Sign up</a></nav>`;

const password = (label, auto, name = 'password') => html`<label class="field">${label}
  <span class="reveal"><input type="password" name="${name}" autocomplete="${auto}" required ${auto === 'new-password' ? html`minlength="8"` : ''} maxlength="128">
  <button type="button" data-reveal aria-label="Show password">Show</button></span></label>`;

function wireReveal(el) {
  el.querySelectorAll('[data-reveal]').forEach((b) => b.addEventListener('click', () => {
    const input = b.previousElementSibling;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    b.textContent = show ? 'Hide' : 'Show';
    b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  }));
}

function submit(el, label, fn) {
  wireReveal(el);
  const form = $('form', el);
  const error = $('.form-error', el);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    error.textContent = '';
    busy($('[type=submit]', form), label, async () => {
      try { await fn(formData(form)); } catch (err) { error.textContent = err.message; }
    });
  });
}

/** The only way back in if a password is forgotten, so make the student save it. */
function showRecovery(el, code, next) {
  frame(el, html`<h1>Save your recovery code</h1>
    <p>If you forget your password, this code is how you reset it. It is shown only once.</p>
    <p class="code" id="code">${code}</p>
    <div class="row"><button class="btn quiet" id="copy">Copy code</button></div>
    <label class="check"><input type="checkbox" id="saved"> I have saved this code somewhere safe</label>
    <button class="btn big block" id="go" disabled>Continue</button>`);
  $('#copy', el).addEventListener('click', () => navigator.clipboard.writeText(code).then(() => toast('Code copied'), () => toast('Select the code and copy it', 'error')));
  $('#saved', el).addEventListener('change', (e) => { $('#go', el).disabled = !e.target.checked; });
  $('#go', el).addEventListener('click', () => navigate(next));
}

export function signup(el) {
  frame(el, html`${switcher('signup')}<h1>Create your account</h1>
    <form novalidate>
      <label class="field">Your name<input name="name" autocomplete="name" required maxlength="60"></label>
      <label class="field">Email<input type="email" name="email" autocomplete="email" required></label>
      ${password('Password (at least 8 characters)', 'new-password')}
      ${password('Confirm password', 'new-password', 'confirm')}
      <label class="check"><input type="checkbox" name="consent"> <span>I agree to the <a href="#/privacy">privacy notice</a>. If I am under 18, my parent or guardian has given permission.</span></label>
      <p class="form-error" role="alert"></p>
      <button class="btn big block" type="submit">Sign up</button>
    </form><p class="small">Already have an account? <a href="#/login">Sign in</a></p>`);
  submit(el, 'Creating account…', async (data) => {
    if (data.password !== data.confirm) throw new Error('The two passwords do not match.');
    const res = await api('/auth/signup', { method: 'POST', body: { ...data, consent: data.consent === 'on' } });
    await signedIn(res.user);
    showRecovery(el, res.recoveryCode, 'onboarding');
  });
}

export function login(el) {
  frame(el, html`${switcher('login')}<h1>Welcome back</h1>
    <form novalidate>
      <label class="field">Email<input type="email" name="email" autocomplete="email" required></label>
      ${password('Password', 'current-password')}
      <p class="small right"><a href="#/forgot">Forgot password?</a></p>
      <p class="form-error" role="alert"></p>
      <button class="btn big block" type="submit">Sign in</button>
    </form><p class="small">New here? <a href="#/signup">Create an account</a></p>`);
  submit(el, 'Signing in…', async (data) => {
    const res = await api('/auth/login', { method: 'POST', body: data });
    await signedIn(res.user);
    navigate(res.user.profile ? 'dashboard' : 'onboarding');
  });
}

export function forgot(el) {
  frame(el, html`<h1>Reset your password</h1><p>Enter the recovery code you saved when you signed up.</p>
    <form novalidate>
      <label class="field">Email<input type="email" name="email" autocomplete="email" required></label>
      <label class="field">Recovery code<input name="recoveryCode" autocomplete="off" required></label>
      ${password('New password (at least 8 characters)', 'new-password')}
      <p class="form-error" role="alert"></p>
      <button class="btn big block" type="submit">Reset password</button>
    </form><p class="small"><a href="#/login">Back to sign in</a></p>`);
  submit(el, 'Resetting…', async (data) => {
    const res = await api('/auth/reset-password', { method: 'POST', body: data });
    await signedIn(res.user);
    showRecovery(el, res.recoveryCode, res.user.profile ? 'dashboard' : 'onboarding');
  });
}
