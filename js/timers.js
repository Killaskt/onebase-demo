// Phase 2a (0.5.0) section B2: pure timer maths. The renderer draws the first state of a timer with these, and the
// app's single 1 s ticker (js/app.js) calls the same functions to update the text in place, so both always agree.
import { fmtDuration } from './spec.js';

// A stored local wall-clock timestamp ('YYYY-MM-DDTHH:MM' or 'YYYY-MM-DDTHH:MM:SS') -> milliseconds, or null.
export function parseStamp(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(v ?? ''));
  if (!m) return null;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)).getTime();
  return Number.isFinite(t) ? t : null;
}

// What a timer shows at `nowMs`.
//   count up   (no seconds): elapsed since `from`; idle (0:00) while `from` is empty.
//   countdown  (seconds):    time left until from + seconds; idle (the full time) while `from` is empty; done at 0.
// Returns { text, state: 'idle' | 'run' | 'done', seconds } (seconds: elapsed, or what is left).
export function timerView({ from, seconds, nowMs }) {
  const start = parseStamp(from);
  const down = Number.isInteger(seconds) && seconds > 0;
  if (start === null) return { text: fmtDuration(down ? seconds : 0), state: 'idle', seconds: down ? seconds : 0 };
  if (!down) {
    const e = Math.max(0, Math.floor((nowMs - start) / 1000));
    return { text: fmtDuration(e), state: 'run', seconds: e };
  }
  const left = Math.min(seconds, Math.ceil((start + seconds * 1000 - nowMs) / 1000));
  if (left <= 0) return { text: fmtDuration(0), state: 'done', seconds: 0 };
  return { text: fmtDuration(left), state: 'run', seconds: left };
}

// Whole seconds from `from` to `to` (both stamps); `to` empty means now. null when `from` can't be read or is after `to`.
export function elapsedSeconds(from, to, nowMs) {
  const a = parseStamp(from);
  if (a === null) return null;
  const b = to === null || to === undefined || to === '' ? nowMs : parseStamp(to);
  if (b === null) return null;
  return Math.max(0, Math.floor((b - a) / 1000));
}
