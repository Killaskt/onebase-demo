// This phone's own count of AI use this month (0.13.0, My Base). Kept in localStorage beside the key and model settings,
// outside the database, so it is never in a backup. The transports call recordAiUsage() after every reply that reports
// token usage, and markFreeCapped() when the free server says this month's free AI is used up. Nothing here sends anything.
// The rules (month roll-over, the free %, wording) are in js/base.js; docs/my-base.md says what the numbers mean.
import { currentLedger, addUsage, markCapped } from './base.js';
import { costUsd } from './ai-prices.js';

export const USAGE_KEY = 'onebase.aiUsage';

function read() { try { return localStorage.getItem(USAGE_KEY); } catch { return null; } }
function write(l) { try { localStorage.setItem(USAGE_KEY, JSON.stringify(l)); } catch { /* not kept */ } }

export const aiUsage = (now = new Date()) => currentLedger(read(), now);

// One reply. path: 'free' (the free server) or 'own' (the person's key); usage: Anthropic's or the server's token counts.
// The estimate prices every input token at the model's full input price (cache reads included), so it errs high.
export function recordAiUsage({ path, model, usage, now = new Date() }) {
  try {
    const u = usage || {};
    const usd = costUsd(model, u.input_tokens, u.output_tokens);
    write(addUsage(read(), { path, usd, now }));
  } catch (e) { console.error('ai usage', e); }
}

export function markFreeCapped(now = new Date()) { write(markCapped(read(), now)); }
