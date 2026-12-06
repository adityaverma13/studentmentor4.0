import { Router } from 'express';
import { run } from '../db.js';
import { loadUser } from '../auth.js';
import { bad, str, num, isDate, isTime, localNow, toMin } from '../util.js';
import { rebuildPlan } from '../planner.js';

export const router = Router();

function time(value, label, optional = false) {
  if (!value && optional) return '';
  if (!isTime(value)) throw bad(`Choose a valid time for ${label}.`);
  return value;
}
const days = (value, label) => {
  const list = [...new Set((Array.isArray(value) ? value : []).map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  if (!list.length && label) throw bad(`Choose at least one ${label}.`);
  return list;
};

export function readProfile(body) {
  let timezone = str(body.timezone, 'Time zone', { max: 60 });
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
  } catch {
    throw bad('That time zone is not recognised.');
  }
  const subjects = [...new Map((Array.isArray(body.subjects) ? body.subjects : [])
    .map((s) => str(s, 'Subject', { max: 50, optional: true })).filter(Boolean)
    .map((s) => [s.toLowerCase(), s])).values()];
  if (!subjects.length || subjects.length > 12) throw bad('Add between 1 and 12 subjects.');

  const p = {
    grade: str(body.grade, 'Class or grade', { max: 40 }),
    school: str(body.school, 'School or college', { max: 120 }),
    board: str(body.board, 'Board', { max: 60 }),
    subjects,
    exam_date: isDate(body.exam_date) ? body.exam_date : null, // optional
    daily_hours: num(body.daily_hours, 'Daily study hours', { min: 0.5, max: 10 }),
    goals: str(body.goals, 'Academic goals', { max: 500 }),
    study_time: time(body.study_time, 'your preferred study time'),
    study_days: days(body.study_days, 'study day'),
    school_days: days(body.school_days),
    school_start: time(body.school_start, 'school start', true),
    school_end: time(body.school_end, 'school end', true),
    wake_time: time(body.wake_time, 'wake-up'),
    sleep_time: time(body.sleep_time, 'bedtime'),
    timezone,
  };
  if (p.school_start && p.school_end && p.school_end <= p.school_start) throw bad('School must end after it starts.');
  const sleepsAfterMidnight = toMin(p.sleep_time) < 5 * 60;
  if (!sleepsAfterMidnight && p.sleep_time <= p.wake_time) throw bad('Bedtime must be after your wake-up time.');
  return p;
}

export const DEFAULT_NOTIFICATIONS = {
  enabled: false, session: true, upcoming: true, pending: true, revision: true, goal: true,
  lead_minutes: 10, goal_time: '07:30', revision_time: '18:00',
};

router.put('/', (req, res) => {
  const profile = readProfile(req.body);
  const old = req.user.profile;
  if (profile.exam_date && profile.exam_date !== old?.exam_date && profile.exam_date < localNow(profile.timezone).date) {
    throw bad('Your next exam date cannot be in the past.');
  }
  profile.notifications = old?.notifications || DEFAULT_NOTIFICATIONS;
  const name = str(req.body.name ?? req.user.name, 'Name', { max: 60 });
  run('UPDATE users SET name = ?, profile = ? WHERE id = ?', name, JSON.stringify(profile), req.user.id);
  const user = loadUser(req.user.id);
  rebuildPlan(user);
  res.json({ user });
});

router.put('/notifications', (req, res) => {
  const profile = req.user.profile;
  if (!profile) throw bad('Finish setting up your profile first.');
  const b = req.body;
  profile.notifications = {
    enabled: !!b.enabled, session: !!b.session, upcoming: !!b.upcoming, pending: !!b.pending,
    revision: !!b.revision, goal: !!b.goal,
    lead_minutes: Math.round(num(b.lead_minutes, 'Early reminder', { min: 5, max: 60 })),
    goal_time: time(b.goal_time, 'the daily goal reminder'),
    revision_time: time(b.revision_time, 'the revision reminder'),
  };
  run('UPDATE users SET profile = ? WHERE id = ?', JSON.stringify(profile), req.user.id);
  res.json({ user: loadUser(req.user.id) });
});
