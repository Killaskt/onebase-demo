// Apple Health connector (native v1, RN-5): the pure part. Turns Health samples into rows for three tables.
// The iPhone app (mobile/src/connectors/health.ts) reads HealthKit with anchored queries
// (@kingstinct/react-native-healthkit) and normalizes each sample to the plain shapes below; everything after that
// is here, so it is tested in CI without a phone. Health data never leaves the device.
//
// Normalized input:
//   workouts: [{ uuid, activity, start, end, minutes?, km?, kcal? }]   start/end: ISO strings or Dates
//   steps:    [{ day: 'YYYY-MM-DD' (local), steps }]                    daily totals (a statistics query)
//   weights:  [{ uuid, at, kg }]
//   deleted:  [uuid]                                                     samples removed in Health (kept here; see below)
import { applyPull } from './connectors.js';

export const HEALTH = {
  id: 'apple-health',
  label: 'Apple Health',
  tables: [
    { name: 'workouts', label: 'Workouts', columns: [
      { key: 'day', kind: 'date', label: 'Day' },
      { key: 'activity', kind: 'text', label: 'Activity' },
      { key: 'started', kind: 'datetime', label: 'Started' },
      { key: 'minutes', kind: 'number', label: 'Minutes' },
      { key: 'km', kind: 'number', label: 'Distance (km)' },
      { key: 'kcal', kind: 'number', label: 'Energy (kcal)' },
    ] },
    { name: 'steps_daily', label: 'Steps', columns: [
      { key: 'day', kind: 'date', label: 'Day' },
      { key: 'steps', kind: 'number', label: 'Steps' },
    ] },
    { name: 'body_weight', label: 'Weight', columns: [
      { key: 'day', kind: 'date', label: 'Day' },
      { key: 'kg', kind: 'number', label: 'Weight (kg)' },
    ] },
  ],
};

// HealthKit activity names, made readable ("HKWorkoutActivityTypeTraditionalStrengthTraining" -> "Traditional strength training").
// The native layer passes the activity's enum NAME (e.g. "running"), never its number: the numbers are Apple's and
// aren't mapped here, so a number reads as plain "Workout" rather than a wrong label.
export function activityName(a) {
  if (a == null || a === '' || typeof a === 'number' || /^\d+$/.test(String(a).trim())) return 'Workout';
  const s = String(a).replace(/^HKWorkoutActivityType/, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : 'Workout';
}

const pad = (n) => String(n).padStart(2, '0');
// The local calendar day of a moment (what the person thinks of as "that day").
export function localDay(at) {
  // A bare date has no time zone: reading it as UTC midnight would show the day before for anyone west of Greenwich.
  if (typeof at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(at.trim())) return at.trim();
  const d = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
// Numbers only: null, '' and booleans are "no value", not 0 (Number(null) === 0 would write a bogus 0).
const num = (v) => (v == null || v === '' || typeof v === 'boolean' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const round = (v, places) => (num(v) == null ? null : Math.round(Number(v) * 10 ** places) / 10 ** places);
const iso = (at) => { const d = at instanceof Date ? at : new Date(at); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };

// Rows for one pull. Bad samples (no id, no date) are dropped, not guessed.
export function healthRows({ workouts = [], steps = [], weights = [] } = {}) {
  const rows = [];
  for (const w of workouts) {
    const day = localDay(w.start);
    if (!w.uuid || !day) continue;
    let minutes = w.minutes;
    if (num(minutes) == null && w.end) minutes = (new Date(w.end) - new Date(w.start)) / 60000;
    if (num(minutes) != null && num(minutes) < 0) minutes = null; // an end before the start is bad data
    rows.push({ table: 'workouts', sourceId: `w:${w.uuid}`, values: { day, activity: activityName(w.activity), started: iso(w.start), minutes: round(minutes, 0), km: round(w.km, 2), kcal: round(w.kcal, 0) } });
  }
  for (const s of steps) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.day || '') || num(s.steps) == null || num(s.steps) < 0) continue;
    // A day's total grows until midnight, so the same day updates its row instead of adding one.
    rows.push({ table: 'steps_daily', sourceId: `steps:${s.day}`, mode: 'upsert', values: { day: s.day, steps: Math.round(Number(s.steps)) } });
  }
  for (const w of weights) {
    const day = localDay(w.at);
    if (!w.uuid || !day || num(w.kg) == null || num(w.kg) <= 0) continue;
    rows.push({ table: 'body_weight', sourceId: `kg:${w.uuid}`, values: { day, kg: round(w.kg, 1) } });
  }
  return rows;
}

// Write one Health pull. Samples deleted in Health are NOT deleted here: the person's base keeps its history unless
// they delete it themselves (no automatic data removal). anchor: the connector's stored anchors, as one JSON string.
export function applyHealthPull(input, { anchor = null, now = new Date() } = {}) {
  return applyPull(HEALTH, { rows: healthRows(input), anchor }, { now });
}
