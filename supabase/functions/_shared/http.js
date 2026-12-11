// Shared helpers for OneBase Edge Functions. Plain JavaScript with Web APIs only, so the same
// file runs in Supabase's Deno runtime and in Node tests (tests/unit/server-*.test.mjs).

// Origins allowed to call the functions from a browser.
export const ALLOWED_ORIGINS = [
  'https://killaskt.github.io',
  'http://localhost:8765',
  'http://localhost:8787',
  'http://127.0.0.1:8765',
  'http://127.0.0.1:8787',
];

export function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, x-onebase-device, x-onebase-turnstile',
    'Access-Control-Max-Age': '86400',
    // Lets the app read its free-usage share (see freeUsageHeaders) from a cross-origin reply.
    'Access-Control-Expose-Headers': 'x-onebase-free-used, x-onebase-free-resets, x-onebase-tester',
    Vary: 'Origin',
  };
}

export function json(status, body, origin, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...corsHeaders(origin), ...extra },
  });
}

// Error body the app understands: { error: { code, message } }.
// Codes: bad_request, too_large, forbidden_origin, rate_limited, paused, over_budget, upstream, server.
export const fail = (status, code, message, origin, extra = {}) => json(status, { error: { code, message } }, origin, extra);

// The caller's IP as seen by Supabase's edge (first entry of x-forwarded-for).
export function clientIp(req) {
  const xf = req.headers.get('x-forwarded-for') || '';
  return xf.split(',')[0].trim() || req.headers.get('cf-connecting-ip') || 'unknown';
}

// Salted SHA-256, hex. Raw IPs and device ids are never stored.
export async function saltedHash(value, salt) {
  const data = new TextEncoder().encode(`${salt}:${value}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// UTC day as YYYY-MM-DD (limits reset at 00:00 UTC).
export const utcDay = (now = new Date()) => now.toISOString().slice(0, 10);

// ---------- free usage share ----------
// Free replies tell the app how much of this device's monthly free allowance is used, as a share only:
//   x-onebase-free-used:   integer percent 0-100 (left out when the per-device cap is off)
//   x-onebase-free-resets: first day of next month, UTC, YYYY-MM-DD
// Never a dollar figure or the cap itself.

// Percent of the cap spent: 0 for nothing, at least 1 for any spend, 100 only once the cap is reached (the point
// where the next request gets device_cap), else rounded down. null when the cap is off (0 or less).
export function freeUsedPct(spent, cap) {
  const c = Number(cap) || 0;
  if (!(c > 0)) return null;
  const s = Number(spent) || 0;
  if (!(s > 0)) return 0;
  if (s >= c) return 100;
  return Math.min(99, Math.max(1, Math.floor((s / c) * 100)));
}

// First day of the next UTC month for a YYYY-MM-DD day.
export function nextMonthStart(day) {
  const y = Number(day.slice(0, 4)); const m = Number(day.slice(5, 7));
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

export function freeUsageHeaders(pct, day) {
  const h = { 'x-onebase-free-resets': nextMonthStart(day) };
  if (pct != null) h['x-onebase-free-used'] = String(pct);
  return h;
}
