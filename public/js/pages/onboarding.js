import { brand, html, set, api, busy, $, $$ } from '../lib.js';
import { state, navigate, signOut } from '../app.js';
import { profileSections, wireSubjects, readProfileForm } from '../profile-form.js';

export async function onboarding(el) {
  const sections = profileSections(state.user.profile || {});
  set(el, html`<main id="main" class="onboard">
    <header class="row between">${brand}<button class="btn quiet" id="out">Sign out</button></header>
    <h1>Let's set up your study profile, ${state.user.name.split(' ')[0]}</h1>
    <p class="step-count" aria-live="polite"></p><span class="meter"><i id="bar"></i></span>
    <form class="card" novalidate>
      ${sections.map((s, i) => html`<section data-step="${i}"><h2>${s.title}</h2>${s.body}</section>`)}
      <p class="form-error" role="alert"></p>
      <div class="row between"><button type="button" class="btn quiet" id="back">Back</button><button type="submit" class="btn" id="next">Continue</button></div>
    </form></main>`);
  const form = $('form', el);
  wireSubjects(form);
  $('#out', el).addEventListener('click', signOut);
  let step = 0;
  const show = () => {
    $$('[data-step]', el).forEach((s) => { s.hidden = Number(s.dataset.step) !== step; });
    $('#back', el).style.visibility = step ? 'visible' : 'hidden';
    $('#next', el).textContent = step === sections.length - 1 ? 'Create my dashboard' : 'Continue';
    $('.step-count', el).textContent = `Step ${step + 1} of ${sections.length}`;
    $('#bar', el).style.width = `${((step + 1) / sections.length) * 100}%`;
    $('.form-error', el).textContent = '';
  };
  $('#back', el).addEventListener('click', () => { step -= 1; show(); });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const invalid = $$(`[data-step="${step}"] :is(input,select,textarea)`, el).find((i) => !i.checkValidity());
    if (invalid) return invalid.reportValidity();
    if (step === 1 && !$$('input[name=subjects]:checked', form).length) {
      $('.form-error', el).textContent = 'Choose at least one subject.';
      return;
    }
    if (step < sections.length - 1) { step += 1; show(); return; }
    busy($('#next', el), 'Saving…', async () => {
      try {
        const res = await api('/profile', { method: 'PUT', body: readProfileForm(form) });
        state.user = res.user;
        navigate('dashboard');
      } catch (err) { $('.form-error', el).textContent = err.message; }
    });
  });
  show();
}
