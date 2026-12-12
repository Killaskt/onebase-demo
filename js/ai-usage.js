// AI use this month (0.13.0, My Base). Kept in localStorage beside the key and model settings, outside the database, so it
// is never in a backup. Nothing here sends anything.
//   - recordAiUsage(): every reply that reports token usage; the own-key estimate on My Base comes from it.
//   - noteFreeReply(): every free-server reply; it keeps the share of this month's free AI the server reported
//     (x-onebase-free-used / x-onebase-free-resets). markFreeCapped() is the fallback when a device_cap error came without them.
// The rules (month roll-over, wording) are in js/base.js; docs/my-base.md says what the numbers mean.
import { currentLedger, addUsage, parseFreeHeaders, freeShare } from './base.js';
import { costUsd } from './ai-prices.js';

export const USAGE_KEY = 'onebase.aiUsage';
export const FREE_SHARE_KEY = 'onebase.freeShare';

function read(k) { try { return localStorage.getItem(k); } catch { return null; } }
function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* not kept */ } }

export const aiUsage = (now = new Date()) => currentLedger(read(USAGE_KEY), now);

// One reply. path: 'free' (the free server) or 'own' (the person's key); usage: Anthropic's or the server's token counts.
// The estimate prices every input token at the model's full input price (cache reads included), so it errs high.
export function recordAiUsage({ path, model, usage, now = new Date() }) {
  try {
    const u = usage || {};
    const usd = costUsd(model, u.input_tokens, u.output_tokens);
    write(USAGE_KEY, addUsage(read(USAGE_KEY), { path, usd, now }));
  } catch (e) { console.error('ai usage', e); }
}

// The free share as last reported this month ({ pct, resets } | null).
export const freeShareNow = (now = new Date()) => freeShare(read(FREE_SHARE_KEY), now);

// A reply from the free server (any status). Keeps { pct, resets, at } when it carried a percent; otherwise changes nothing.
export function noteFreeReply(res, now = new Date()) {
  try {
    const h = res && res.headers;
    const got = parseFreeHeaders(h && typeof h.get === 'function' ? (n) => h.get(n) : null);
    if (got) write(FREE_SHARE_KEY, { pct: got.pct, resets: got.resets, at: now.toISOString() });
    if (h && typeof h.get === 'function' && h.get('x-onebase-tester') === '1') setTester(true); // TEMPORARY (remove before launch)
  } catch { /* not kept */ }
}

// The free server said this month's free AI is used up (device_cap). Keeps the reset date if one is known.
export function markFreeCapped(now = new Date()) {
  const s = freeShareNow(now);
  write(FREE_SHARE_KEY, { pct: 100, resets: s ? s.resets : null, at: now.toISOString() });
}

// TEMPORARY (remove before launch): the server marks the owner's test devices with x-onebase-tester: 1; the flag shows the
// "Refill free AI (testing)" button on My Base. See docs/ai-server.md "Temporary tester refill".
export const TESTER_KEY = 'onebase.tester';
export function isTester() { return read(TESTER_KEY) === '1'; }
// 0.18.3: the button shows on every free device until the server refuses it once (403 sets TESTER_DENIED), so a listed
// device that hasn't had a free reply yet (a new PWA install, for example) still sees it. A tester header clears the refusal.
export const TESTER_DENIED_KEY = 'onebase.tester.denied';
export function showRefill() { return isTester() || read(TESTER_DENIED_KEY) !== '1'; }
export function setTester(on) {
  try {
    if (on) { localStorage.setItem(TESTER_KEY, '1'); localStorage.removeItem(TESTER_DENIED_KEY); } else { localStorage.removeItem(TESTER_KEY); localStorage.setItem(TESTER_DENIED_KEY, '1'); }
  } catch { /* not kept */ }
}
