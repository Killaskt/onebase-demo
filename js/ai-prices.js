// What an AI call is expected to cost, on the device (0.9.0, L11). One place for the price map and the arithmetic.
// These are ESTIMATES for the "This import may cost about X" question and the import metrics (My Base > Import history).
// The free server charges from its own ops_config.model_prices; keep the two in step when a price changes. USD per million tokens.
// Opus has no server price (free AI never runs it): its numbers are twice Sonnet's, the ratio docs/ai-server.md uses.
export const AI_PRICES = {
  'claude-sonnet-5-5': { in: 2, out: 10 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
  'claude-opus-5-5': { in: 4, out: 20 },
};
const UNKNOWN = AI_PRICES['claude-opus-5-5']; // an unlisted model is costed at the dearest price, so the question is never too low

// Ask before an AI call that is expected to cost more than this (USD) ...
export const COST_CONFIRM_USD = 0.02;
// ... or more than this share of the device's remaining free AI this month (only when the app knows it, see needsCostConfirm).
export const COST_CONFIRM_SHARE = 1 / 3;

export const priceOf = (model) => (Object.prototype.hasOwnProperty.call(AI_PRICES, model) ? AI_PRICES[model] : UNKNOWN);
export const costUsd = (model, tokensIn, tokensOut) => {
  const p = priceOf(model);
  return ((Number(tokensIn) || 0) * p.in + (Number(tokensOut) || 0) * p.out) / 1e6;
};
// A rough token count for text: about 3.5 characters a token for JSON and short names (an over-count, on purpose).
export const estimateTokens = (text) => Math.ceil(String(text || '').length / 3.5);

// True when the call should be confirmed first. `remainingFreeUsd` is what is left of the device's free AI this month; the
// app does not know that today (the server keeps the count), so callers pass null and only the 2-cent rule applies.
export function needsCostConfirm({ estimateUsd, remainingFreeUsd = null }) {
  if (!(estimateUsd > 0)) return false;
  if (estimateUsd > COST_CONFIRM_USD) return true;
  return typeof remainingFreeUsd === 'number' && remainingFreeUsd >= 0 && estimateUsd > remainingFreeUsd * COST_CONFIRM_SHARE;
}

// "under 1¢", "2.4¢", "12¢", "$1.20"
export function formatCost(usd) {
  const cents = (Number(usd) || 0) * 100;
  if (cents >= 100) return `$${(cents / 100).toFixed(2)}`;
  if (cents <= 0) return '0¢';
  if (cents < 1) return 'under 1¢';
  return `${cents < 10 ? (Math.round(cents * 10) / 10).toString() : Math.round(cents)}¢`;
}
