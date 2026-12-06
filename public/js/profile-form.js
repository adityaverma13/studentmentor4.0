// The study profile fields, shared by onboarding and settings.
import { html, raw, $, $$, set } from './lib.js';

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
const BOARDS = ['CBSE', 'ICSE / ISC', 'State Board', 'IB', 'Cambridge (IGCSE / A Level)', 'University / College', 'Other'];
const SUGGESTED = ['Mathematics', 'Science', 'English', 'Social Science', 'Hindi', 'Physics', 'Chemistry', 'Biology', 'Computer Science', 'Accountancy', 'Economics', 'Business Studies'];

const dayPicker = (name, chosen) => html`<div class="pills">${DAYS.map(([v, l]) => html`<label class="pill"><input type="checkbox" name="${name}" value="${v}" ${chosen.includes(v) ? 'checked' : ''}><span>${l}</span></label>`)}</div>`;
const field = (label, name, value, attrs = '') => html`<label class="field">${label}<input name="${name}" value="${value ?? ''}" ${raw(attrs)}></label>`;
const timeField = (label, name, value) => html`<label class="field">${label}<input type="time" name="${name}" value="${value ?? ''}"></label>`;

export function profileSections(p = {}) {
  const board = p.board && !BOARDS.includes(p.board) ? [...BOARDS, p.board] : BOARDS;
  return [
    { title: 'About your studies', body: html`
      ${field('Class or grade', 'grade', p.grade, 'required maxlength="40" placeholder="For example, Class 10"')}
      ${field('School or college', 'school', p.school, 'required maxlength="120"')}
      <label class="field">Board<select name="board" required><option value="">Choose your board</option>${board.map((b) => html`<option ${b === p.board ? 'selected' : ''}>${b}</option>`)}</select></label>
      <label class="field">Academic goals<textarea name="goals" rows="3" maxlength="500" required placeholder="For example, score above 75% in Mathematics">${p.goals || ''}</textarea></label>` },
    { title: 'Subjects and exam', body: html`
      <fieldset><legend>Your subjects</legend>
        <div class="pills" data-subjects>${[...new Set([...SUGGESTED, ...(p.subjects || [])])].map((s) => html`<label class="pill"><input type="checkbox" name="subjects" value="${s}" ${(p.subjects || []).includes(s) ? 'checked' : ''}><span>${s}</span></label>`)}</div>
        <div class="inline-add"><input data-new-subject maxlength="50" placeholder="Add another subject" aria-label="Add another subject"><button type="button" class="btn quiet" data-add-subject>Add</button></div>
      </fieldset>
      <label class="field">Next exam date (quick choice)<select data-exam-quick><option value="">Choose how far away it is</option><option value="30">In about 1 month</option><option value="60">In about 2 months</option><option value="90">In about 3 months</option><option value="120">In about 4 months</option><option value="180">In about 6 months</option></select></label>
      ${field('Or type the exact date (YYYY-MM-DD)', 'exam_date', p.exam_date, 'type="date" required placeholder="YYYY-MM-DD" pattern="\\d{4}-\\d{2}-\\d{2}"')}
      <p class="muted small">Not sure of the date? Choose an approximate one. You can change it later in Settings.</p>` },
    { title: 'Your daily routine', body: html`
      <div class="grid two">
        <label class="field">Study hours available per day<input type="number" name="daily_hours" min="0.5" max="10" step="0.5" value="${p.daily_hours ?? 2}" required></label>
        ${timeField('Preferred study time', 'study_time', p.study_time || '16:00')}
        ${timeField('Wake-up time', 'wake_time', p.wake_time || '06:30')}
        ${timeField('Bedtime', 'sleep_time', p.sleep_time || '22:00')}
        ${timeField('School or college starts (optional)', 'school_start', p.school_start ?? '08:00')}
        ${timeField('School or college ends (optional)', 'school_end', p.school_end ?? '14:30')}
      </div>
      <fieldset><legend>School or college days</legend>${dayPicker('school_days', p.school_days || [1, 2, 3, 4, 5])}</fieldset>
      <fieldset><legend>Days you want to study</legend>${dayPicker('study_days', p.study_days || [1, 2, 3, 4, 5, 6])}</fieldset>
      ${field('Time zone', 'timezone', p.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone, 'required')}` },
  ];
}

export function wireSubjects(form) {
  const quick = $('[data-exam-quick]', form);
  quick?.addEventListener('change', () => {
    if (!quick.value) return;
    const d = new Date();
    d.setDate(d.getDate() + Number(quick.value));
    const pad = (n) => String(n).padStart(2, '0');
    form.elements.exam_date.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
  const input = $('[data-new-subject]', form);
  const add = () => {
    const name = input.value.trim().replace(/[|]/g, '');
    if (!name) return;
    const existing = $$('input[name=subjects]', form).find((i) => i.value.toLowerCase() === name.toLowerCase());
    if (existing) existing.checked = true;
    else {
      const holder = document.createElement('span');
      set(holder, html`<label class="pill"><input type="checkbox" name="subjects" value="${name}" checked><span>${name}</span></label>`);
      $('[data-subjects]', form).append(holder.firstElementChild);
    }
    input.value = '';
  };
  $('[data-add-subject]', form).addEventListener('click', add);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
}

export function readProfileForm(form) {
  const f = new FormData(form);
  return { ...Object.fromEntries(f), subjects: f.getAll('subjects'), school_days: f.getAll('school_days').map(Number), study_days: f.getAll('study_days').map(Number) };
}
