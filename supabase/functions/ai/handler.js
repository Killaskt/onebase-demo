// Free AI for people without their own Anthropic key. Plain JavaScript with Web APIs only, so
// it runs in Supabase's Deno runtime (index.ts) and in Node tests (tests/unit/server-ai.test.mjs).
//
//   handleAi(req, { db, env, fetch, now, log })
//     db:  { getConfig() -> ops_config row,
//            monthCost(day, scope = 'global', subject = 'global') -> number (spend this month up to day),
//            getUsage(day, scope, subject) -> { cost_usd, ... } | null,
//            bump({ day, scope, subject, new, edit, chat, input, output, cost }) -> usage_daily row }
//     env: { ANTHROPIC_API_KEY, ONEBASE_HASH_SALT, TURNSTILE_SECRET?, ONEBASE_ALLOW_NO_ORIGIN? }
//     fetch, now: injected for tests. log: optional (defaults to console.log); never given prompts.
import { ALLOWED_ORIGINS, corsHeaders, fail, json, clientIp, saltedHash, sha256Hex, utcDay, freeUsedPct, freeUsageHeaders } from '../_shared/http.js';
import { cachedSystem, tokenCounts, countsOfAppUsage, usageCost, validPrice } from '../_shared/cost.js';
import {
  CHAT_MODEL, CHAT_MARKER, CHAT_MAX_BODY, CHAT_PER_DAY, checkChatRequest, isChatError, upstreamBody, filterReply,
} from '../_shared/chat.js';
import {
  MAP_MODEL, MAP_MARKER, MAP_MAX_BODY, checkMapRequest, isMapError, upstreamBody as mapUpstreamBody, filterReply as filterMapReply,
} from '../_shared/map.js';
import {
  PHOTO_MODEL, PHOTO_MARKER, PHOTO_MAX_BODY, checkPhotoRequest, isPhotoError, upstreamBody as photoUpstreamBody, filterReply as filterPhotoReply,
} from '../_shared/photo.js';

// 200 KB for every kind but 'photo', which carries one image (up to PHOTO_MAX_BODY, about 2.8 MB). The kind is only known
// after the body is read, so the early checks use the larger cap and the smaller one is applied right after parsing.
export const MAX_BODY = 200 * 1024;
export const MAX_MESSAGES = 40;
const EFFORTS = ['low', 'medium', 'high'];
const ANTHROPIC_VERSION = '2026-10-21'; // keep in step with js/agent.js

// TEMPORARY (remove before launch): tester refill helpers. A missing tester_devices column reads as no testers.
const TESTER_HEADER = { 'x-onebase-tester': '1' };
// An entry is either the raw device id or its salted hash (the usage_daily device subject), so devices that already used free
// AI can be listed from usage_daily without knowing their raw ids.
const isTester = (cfg, device, hashed) => Array.isArray(cfg && cfg.tester_devices)
  && (cfg.tester_devices.includes(device) || cfg.tester_devices.includes(hashed));

export async function handleAi(req, deps) {
  const { db, env, fetch: doFetch, now = () => new Date(), log = (o) => console.log(JSON.stringify(o)) } = deps;
  const t0 = Date.now();
  const origin = req.headers.get('origin') || '';
  let testerExtra = {}; // TEMPORARY (remove before launch): { 'x-onebase-tester': '1' } once the device is a tester
  const reject = (status, code, message) => {
    log({ fn: 'ai', status, code, ms: Date.now() - t0 });
    return fail(status, code, message, origin, testerExtra);
  };

  if (origin ? !ALLOWED_ORIGINS.includes(origin) : env.ONEBASE_ALLOW_NO_ORIGIN !== '1') {
    return reject(403, 'forbidden_origin', 'Origin not allowed.');
  }
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (req.method !== 'POST') return reject(405, 'bad_request', 'POST only.');

  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > PHOTO_MAX_BODY) return reject(413, 'too_large', 'Request too large.');
  const raw = await req.text();
  const rawBytes = new TextEncoder().encode(raw).length;
  if (rawBytes > PHOTO_MAX_BODY) return reject(413, 'too_large', 'Request too large.');
  let body = null;
  try { body = JSON.parse(raw); } catch { body = null; }
  // Over 200 KB only a photo request may pass; anything else (valid JSON or not) is too large, as before.
  if (rawBytes > MAX_BODY && !(body && typeof body === 'object' && body.kind === 'photo')) return reject(413, 'too_large', 'Request too large.');
  if (body === null && raw.trim() !== 'null') return reject(400, 'bad_request', 'Invalid JSON.');
  if (!body || typeof body !== 'object') return reject(400, 'bad_request', 'Invalid request.');

  const { kind, system, messages, effort, device } = body;
  // TEMPORARY (remove before launch): tester refill. Only for devices listed in ops_config.tester_devices.
  if (kind === 'refill') {
    if (typeof device !== 'string' || !device || device.length > 128) return reject(400, 'bad_request', 'Missing device id.');
    let tcfg; try { tcfg = await db.getConfig(); } catch { tcfg = null; }
    if (!tcfg) return reject(500, 'server', 'Settings unavailable.');
    const tsubject = await saltedHash(device, env.ONEBASE_HASH_SALT || '');
    if (!isTester(tcfg, device, tsubject)) { log({ fn: 'ai', kind: 'refill', status: 403 }); return fail(403, 'not_allowed', 'Not available.', origin); }
    const rday = utcDay(now());
    try { await db.resetDeviceMonth(rday, tsubject); } catch { log({ fn: 'ai', kind: 'refill', status: 500 }); return fail(500, 'server', 'Usage unavailable.', origin); }
    log({ fn: 'ai', kind: 'refill', status: 200 });
    return json(200, { ok: true }, origin, { 'cache-control': 'no-store', ...freeUsageHeaders(0, rday), ...TESTER_HEADER });
  }
  if (kind !== 'new' && kind !== 'edit' && kind !== 'chat' && kind !== 'map' && kind !== 'photo') return reject(400, 'bad_request', 'Invalid kind.');
  const isChat = kind === 'chat';
  const isMap = kind === 'map';
  const isPhoto = kind === 'photo';
  if (!EFFORTS.includes(effort)) return reject(400, 'bad_request', 'Invalid effort.');
  if (typeof system !== 'string' || !system) return reject(400, 'bad_request', 'Missing system prompt.');
  if (typeof device !== 'string' || !device || device.length > 128) return reject(400, 'bad_request', 'Missing device id.');
  // Free chat (kind 'chat'): summaries only, summary tools only, no rows (see ../_shared/chat.js).
  let chat = null; let map = null; let photo = null;
  if (isChat) {
    if (raw.length > CHAT_MAX_BODY) return reject(413, 'too_large', 'Request too large.');
    try { chat = checkChatRequest(body); } catch (e) {
      if (!isChatError(e)) return reject(400, 'bad_request', 'Invalid request.');
      return reject(e.code === 'prompt_not_allowed' ? 403 : e.code === 'step_cap' ? 429 : 400, e.code, e.message);
    }
  } else if (isMap) {
    // Import mapping (kind 'map'): column names, types, table schemas and at most 5 sample rows (see ../_shared/map.js).
    if (new TextEncoder().encode(raw).length > MAP_MAX_BODY) return reject(413, 'too_large', 'Request too large.');
    try { map = checkMapRequest(body); } catch (e) {
      if (!isMapError(e)) return reject(400, 'bad_request', 'Invalid request.');
      return reject(e.code === 'prompt_not_allowed' ? 403 : 400, e.code, e.message);
    }
  } else if (isPhoto) {
    // Photo import (kind 'photo'): one downscaled image and the target table's columns (see ../_shared/photo.js).
    try { photo = checkPhotoRequest(body); } catch (e) {
      if (!isPhotoError(e)) return reject(400, 'bad_request', 'Invalid request.');
      return reject(e.code === 'prompt_not_allowed' ? 403 : e.code === 'too_large' ? 413 : 400, e.code, e.message);
    }
  } else {
    if (system.startsWith(CHAT_MARKER) || system.startsWith(MAP_MARKER) || system.startsWith(PHOTO_MARKER)) return reject(403, 'prompt_not_allowed', 'This version of OneBase needs an update.');
    if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES
      || !messages.every((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')) {
      return reject(400, 'bad_request', 'Invalid messages.');
    }
  }

  let cfg;
  try { cfg = await db.getConfig(); } catch { cfg = null; }
  if (!cfg) return reject(500, 'server', 'Settings unavailable.');
  if (!cfg.ai_enabled) return reject(503, 'paused', 'AI building is paused.');
  if (isTester(cfg, device, await saltedHash(device, env.ONEBASE_HASH_SALT || ''))) testerExtra = TESTER_HEADER; // TEMPORARY (remove before launch)
  const monthlyCap = Number(cfg.monthly_cap_usd) || 0;
  if (!(monthlyCap > 0)) return reject(503, 'paused', 'Free AI is not set up.');

  // The model the user picked in the chat. Allowed only when it has a price (model_prices, or the
  // legacy ai_model + price_* columns), so every call is costed against the caps.
  // Free chat is always Haiku (D5), import mapping always MAP_MODEL and photo import always PHOTO_MODEL, whatever the request says.
  const model = isChat ? CHAT_MODEL : isMap ? MAP_MODEL : isPhoto ? PHOTO_MODEL : body.model == null || body.model === '' ? cfg.ai_model : body.model;
  const priced = cfg.model_prices && typeof cfg.model_prices === 'object' ? cfg.model_prices : {};
  const price = typeof model !== 'string' ? null
    : Object.prototype.hasOwnProperty.call(priced, model) ? priced[model]
      : model === cfg.ai_model ? { in: cfg.price_in_per_mtok, out: cfg.price_out_per_mtok } : null;
  if (!validPrice(price)) return reject(400, 'model_not_allowed', 'That model is not offered.');

  const hash = await sha256Hex(system);
  if (!(cfg.allowed_prompt_hashes || []).includes(hash)) return reject(403, 'prompt_not_allowed', 'This version of OneBase needs an update.');

  if (cfg.turnstile_required) {
    if (!env.TURNSTILE_SECRET) return reject(503, 'paused', 'Verification is not set up.');
    const token = req.headers.get('x-onebase-turnstile') || '';
    let ok = false;
    if (token) {
      try {
        const r = await doFetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: clientIp(req) }).toString(),
        });
        ok = !!(r.ok && (await r.json()).success);
      } catch { ok = false; }
    }
    if (!ok) return reject(403, 'turnstile_failed', 'Verification failed.');
  }

  const today = utcDay(now());
  const dailyCap = cfg.daily_cap_usd != null ? Number(cfg.daily_cap_usd) : monthlyCap / 30;
  let month; let dayRow;
  try {
    month = Number(await db.monthCost(today)) || 0;
    dayRow = await db.getUsage(today, 'global', 'global');
  } catch { return reject(500, 'server', 'Usage unavailable.'); }
  if (month >= monthlyCap || (Number(dayRow && dayRow.cost_usd) || 0) >= dailyCap) {
    return reject(429, 'over_budget', 'Free building is paused for today.');
  }

  // Count the request BEFORE calling Anthropic so parallel requests cannot slip past the limits.
  const salt = env.ONEBASE_HASH_SALT || '';
  const subjects = [
    { scope: 'device', subject: await saltedHash(device, salt) },
    { scope: 'ip', subject: await saltedHash(clientIp(req), salt) },
    { scope: 'global', subject: 'global' },
  ];
  // Per-device monthly spend cap (device_month_cap_usd; 0 = off). Cost is recorded after each call,
  // so one build can run slightly past the cap; the daily device counts bound that.
  const deviceCap = Number(cfg.device_month_cap_usd) || 0;
  let spent = 0; // read only when the cap is on; the free-usage share is only sent then
  if (deviceCap > 0) {
    try { spent = Number(await db.monthCost(today, 'device', subjects[0].subject)) || 0; } catch { return reject(500, 'server', 'Usage unavailable.'); }
    if (spent >= deviceCap) {
      log({ fn: 'ai', status: 429, code: 'device_cap', ms: Date.now() - t0 });
      return fail(429, 'device_cap', 'Monthly free limit reached on this device.', origin, { ...freeUsageHeaders(100, today), ...testerExtra });
    }
  }
  // Headers for a successful reply: the share of this device's free month used (see _shared/http.js). Streamed kinds send
  // them before the stream, so with the spend before this call; the others after adding this call's cost.
  const usageHeaders = (cost = 0) => ({ ...freeUsageHeaders(freeUsedPct(spent + cost, deviceCap), today), ...testerExtra });
  const isNew = kind === 'new';
  // Import mapping and photo import count as an edit (edit_count, device_edit_per_day): one per request, no migration.
  // Chat counts one per typed message (its tool steps are costed but not counted again); the steps per
  // message are capped in checkChatRequest.
  const counts = isChat ? { new: 0, edit: 0, chat: chat.newTurn ? 1 : 0 } : { new: isNew ? 1 : 0, edit: isNew ? 0 : 1, chat: 0 };
  const bump = (s, o) => db.bump({ day: today, scope: s.scope, subject: s.subject, new: 0, edit: 0, chat: 0, input: 0, output: 0, cost: 0, ...o });
  const refund = async (upto) => {
    for (const s of subjects.slice(0, upto)) { try { await bump(s, { new: -counts.new, edit: -counts.edit, chat: -counts.chat }); } catch { /* best effort */ } }
  };
  const limit = (isChat ? CHAT_PER_DAY : isNew ? Number(cfg.device_new_per_day) : Number(cfg.device_edit_per_day)) || 0;
  const limits = [limit, limit * (Number(cfg.ip_multiplier) || 1)];
  const countOf = (row) => Number(isChat ? row.chat_count : isNew ? row.new_count : row.edit_count) || 0;
  try {
    for (let i = 0; i < 2; i++) {
      const row = await bump(subjects[i], counts);
      if (countOf(row) > limits[i]) { await refund(i + 1); return reject(429, 'rate_limited', 'Daily limit reached.'); }
    }
    await bump(subjects[2], counts);
  } catch { return reject(500, 'server', 'Usage unavailable.'); }

  if (isPhoto) return photoReply({ usageHeaders, photo, system, cfg, env, doFetch, price, subjects, bump, refund, log, t0, origin });
  if (isMap) return mapReply({ usageHeaders, map, system, cfg, env, doFetch, price, subjects, bump, refund, log, t0, origin });
  if (isChat) return chatReply({ usageHeaders, chat, system, cfg, env, doFetch, price, subjects, bump, refund, log, t0, origin });

  const maxTokens = Number(cfg.ai_max_tokens) || 16000;
  let upstream;
  try {
    upstream = await doFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        max_tokens: Math.min(Number(body.max_tokens) || maxTokens, maxTokens),
        stream: true,
        system: cachedSystem(system), // 5-minute prompt cache; the hash check above used the client's string
        messages,
        output_config: { effort },
      }),
    });
  } catch { upstream = null; }
  if (!upstream || upstream.status !== 200 || !upstream.body) {
    await refund(3);
    log({ fn: 'ai', status: 502, upstream: upstream ? upstream.status : 'fetch_failed', ms: Date.now() - t0 });
    return fail(502, 'upstream', 'The AI service is unavailable. Try again in a moment.', origin);
  }

  // Pass the SSE bytes straight through while reading token usage from the events.
  const reader = upstream.body.getReader();
  const dec = new TextDecoder();
  let buf = ''; let tc = tokenCounts(null); let tokOut = 0; let recorded = false;
  const scan = (text) => {
    for (const block of text.split(/\r?\n\r?\n/)) {
      const line = block.split(/\r?\n/).find((l) => l.startsWith('data:'));
      if (!line) continue;
      let d; try { d = JSON.parse(line.slice(5)); } catch { continue; }
      if (d.type === 'message_start' && d.message && d.message.usage) {
        const u = d.message.usage;
        tc = tokenCounts(u);
      } else if (d.type === 'message_delta' && d.usage && d.usage.output_tokens != null) tokOut = d.usage.output_tokens;
    }
  };
  const record = async () => {
    if (recorded) return; recorded = true;
    const cost = usageCost(price, tc, tokOut);
    for (const s of subjects) { try { await bump(s, { input: tc.total, output: tokOut, cost }); } catch { /* logged below */ } }
    log({ fn: 'ai', status: 200, kind, model, in: tc.total, cache_read: tc.read, cache_write: tc.write, out: tokOut, cost, ms: Date.now() - t0 });
  };
  const stream = new ReadableStream({
    async pull(ctrl) {
      let r;
      try { r = await reader.read(); } catch { await record(); ctrl.error(new Error('upstream stream failed')); return; }
      if (r.done) {
        buf += dec.decode(); scan(buf);
        await record();
        ctrl.close();
        return;
      }
      ctrl.enqueue(r.value);
      buf += dec.decode(r.value, { stream: true });
      const cut = buf.lastIndexOf('\n\n');
      if (cut >= 0) { scan(buf.slice(0, cut + 2)); buf = buf.slice(cut + 2); }
    },
    async cancel() {
      scan(buf);
      try { await reader.cancel(); } catch { /* already closed */ }
      await record();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', ...corsHeaders(origin), ...usageHeaders() },
  });
}

// Free chat: one bounded, non-streamed Haiku request; the reply is filtered before it goes back.
async function chatReply({ usageHeaders, chat, system, cfg, env, doFetch, price, subjects, bump, refund, log, t0, origin }) {
  let upstream; let data = null;
  try {
    upstream = await doFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify(upstreamBody({ system, summary: chat.summary, tools: chat.tools, messages: chat.messages }, cfg.ai_max_tokens)),
    });
    if (upstream && upstream.status === 200) data = await upstream.json();
  } catch { data = null; }
  if (!data) {
    await refund(3);
    log({ fn: 'ai', status: 502, kind: 'chat', upstream: upstream ? upstream.status : 'fetch_failed', ms: Date.now() - t0 });
    return fail(502, 'upstream', 'The AI service is unavailable. Try again in a moment.', origin);
  }
  const out = filterReply(data, chat.tools);
  const tc = countsOfAppUsage(out.usage); const tokOut = out.usage.output_tokens;
  const cost = usageCost(price, tc, tokOut);
  for (const s of subjects) { try { await bump(s, { input: tc.total, output: tokOut, cost }); } catch { /* logged below */ } }
  log({ fn: 'ai', status: 200, kind: 'chat', model: CHAT_MODEL, in: tc.total, cache_read: tc.read, cache_write: tc.write, out: tokOut, cost, steps: chat.steps, ms: Date.now() - t0 });
  return json(200, out, origin, { 'cache-control': 'no-store', ...usageHeaders(cost) });
}

// Import mapping: one bounded, non-streamed request; the reply is filtered down to one JSON mapping before it goes back.
async function mapReply({ usageHeaders, map, system, cfg, env, doFetch, price, subjects, bump, refund, log, t0, origin }) {
  let upstream; let data = null;
  try {
    upstream = await doFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify(mapUpstreamBody({ system, request: map }, cfg.ai_max_tokens)),
    });
    if (upstream && upstream.status === 200) data = await upstream.json();
  } catch { data = null; }
  if (!data) {
    await refund(3);
    log({ fn: 'ai', status: 502, kind: 'map', upstream: upstream ? upstream.status : 'fetch_failed', ms: Date.now() - t0 });
    return fail(502, 'upstream', 'The AI service is unavailable. Try again in a moment.', origin);
  }
  const out = filterMapReply(data, map);
  const tc = countsOfAppUsage(out.usage); const tokOut = out.usage.output_tokens;
  const cost = usageCost(price, tc, tokOut);
  for (const s of subjects) { try { await bump(s, { input: tc.total, output: tokOut, cost }); } catch { /* logged below */ } }
  log({ fn: 'ai', status: 200, kind: 'map', model: MAP_MODEL, in: tc.total, cache_read: tc.read, cache_write: tc.write, out: tokOut, cost, ok: !!out.mapping, ms: Date.now() - t0 });
  return json(200, out, origin, { 'cache-control': 'no-store', ...usageHeaders(cost) });
}

// Photo import: one bounded, non-streamed request with the one image; the reply is filtered down to one { columns, rows }
// table for the target's columns before it goes back. Nothing about the photo or the rows is logged.
async function photoReply({ usageHeaders, photo, system, cfg, env, doFetch, price, subjects, bump, refund, log, t0, origin }) {
  let upstream; let data = null;
  try {
    upstream = await doFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify(photoUpstreamBody({ system, request: photo }, cfg.ai_max_tokens)),
    });
    if (upstream && upstream.status === 200) data = await upstream.json();
  } catch { data = null; }
  if (!data) {
    await refund(3);
    log({ fn: 'ai', status: 502, kind: 'photo', upstream: upstream ? upstream.status : 'fetch_failed', ms: Date.now() - t0 });
    return fail(502, 'upstream', 'The AI service is unavailable. Try again in a moment.', origin);
  }
  const out = filterPhotoReply(data, photo);
  const tc = countsOfAppUsage(out.usage); const tokOut = out.usage.output_tokens;
  const cost = usageCost(price, tc, tokOut);
  for (const s of subjects) { try { await bump(s, { input: tc.total, output: tokOut, cost }); } catch { /* logged below */ } }
  log({ fn: 'ai', status: 200, kind: 'photo', model: PHOTO_MODEL, in: tc.total, cache_read: tc.read, cache_write: tc.write, out: tokOut, cost, ok: !!out.table, ms: Date.now() - t0 });
  return json(200, out, origin, { 'cache-control': 'no-store', ...usageHeaders(cost) });
}
