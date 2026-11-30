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
export const fail = (status, code, message, origin) => json(status, { error: { code, message } }, origin);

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
