// Time of day and weekday columns (Toolkit v2, OneBase 0.15.0). Pure: no DOM, no database.
//   "time"    HH:MM text ("09:30"), for timetables. Typed as 9:30, 9.30, 930 or 9:30 pm; always stored as 24-hour HH:MM.
//   "weekday" a whole number 1 to 7, Monday first (1 Monday ... 7 Sunday), for entries that repeat every week.
// Both bind to an existing text / number column (kindsFit in js/spec.js), so My Base and import read them tolerantly.

export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad = (n) => String(n).padStart(2, '0');

// "9:30", "09:30:15", "9.30", "930", "0930", "9:30 pm", "9pm", "12 am" -> "HH:MM" (24-hour). null when it can't be read.
export function parseTime(v) {
  if (v === null || v === undefined) return null;
  const t = String(v).trim().toLowerCase();
  if (!t) return null;
  let m = /^(\d{1,2})(?:[:.h](\d{2}))?(?::\d{2}(?:\.\d+)?)?\s*(am|pm|a\.m\.|p\.m\.)?$/.exec(t);
  if (!m) m = /^(\d{1,2})(\d{2})\s*(am|pm)?$/.exec(t); // 930, 0930, 1830
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  const ap = m[3] ? m[3][0] : null;
  if (min > 59) return null;
  if (ap) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (ap === 'p' ? 12 : 0);
  } else if (h > 23) return null;
  return `${pad(h)}:${pad(min)}`;
}
// A stored time as shown: "09:30". Anything unreadable is shown as it is.
export const fmtTime = (v) => { if (v === null || v === undefined || v === '') return ''; return parseTime(v) || String(v); };
// Minutes after midnight (0 to 1439), or null.
export function timeMinutes(v) { const t = parseTime(v); return t === null ? null : Number(t.slice(0, 2)) * 60 + Number(t.slice(3)); }
// The hour (0 to 23) of a stored time, or null.
export function timeHour(v) { const t = parseTime(v); return t === null ? null : Number(t.slice(0, 2)); }

// 1 to 7, "mon", "Monday", "Tue.", "3" -> 1 to 7 (Monday first). null when it can't be read.
export function parseWeekday(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isInteger(v) && v >= 1 && v <= 7 ? v : null;
  const t = String(v).trim().toLowerCase().replace(/\.$/, '');
  if (!t) return null;
  if (/^\d+$/.test(t)) { const n = Number(t); return n >= 1 && n <= 7 ? n : null; }
  const i = WEEKDAY_NAMES.findIndex((d) => d.toLowerCase() === t || d.slice(0, 3).toLowerCase() === t || (t.length >= 3 && d.toLowerCase().startsWith(t)));
  return i < 0 ? null : i + 1;
}
// 1 -> "Mon" (or "Monday" when short is false). Unreadable values come back as text.
export function weekdayName(v, short = true) {
  const n = parseWeekday(v);
  if (n === null) return v === null || v === undefined ? '' : String(v);
  return (short ? WEEKDAY_SHORT : WEEKDAY_NAMES)[n - 1];
}
// The weekday (1 Monday ... 7 Sunday) of a 'YYYY-MM-DD' day (or the day part of a datetime). null when it isn't a day.
export function weekdayOfDay(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd ?? ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : ((d.getDay() + 6) % 7) + 1;
}
