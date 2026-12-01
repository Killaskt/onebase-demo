// Feedback upload endpoint logic. Plain JavaScript with Web APIs only, so it runs in Supabase's
// Deno runtime (via index.ts) and in Node tests with fakes (tests/unit/server-feedback.test.mjs).
//
// handleFeedback(req, deps) -> Response
//   deps.db:      { config() -> { feedback_enabled, feedback_per_ip_per_day },
//                   bump(day, scope, subject, n) -> new_count (number),
//                   insert(row) -> { error?: { code, message } } }
//   deps.storage: { upload(path, bytes: Uint8Array, contentType) -> { error?: { statusCode, message } } }
//   deps.env:     { ONEBASE_HASH_SALT, ONEBASE_ALLOW_NO_ORIGIN }
//   deps.now:     () => Date
//   deps.log:     optional (line: string) => void. Only ids, status and timings are ever logged.
import { ALLOWED_ORIGINS, corsHeaders, json, fail, clientIp, saltedHash, utcDay } from '../_shared/http.js';

const MAX_BODY_CHARS = 16 * 1024 * 1024;
const MAX_NOTE = 4000;
const MAX_CONTEXT_BYTES = 200000;
const MAX_IMAGES = 3;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const KINDS = ['bug', 'idea', 'other'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const text = (v, max) => (typeof v === 'string' && v ? v.slice(0, max) : null);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

function decodeJpeg(b64) {
  if (typeof b64 !== 'string' || !b64) return null;
  if (Math.floor((b64.length * 3) / 4) > MAX_IMAGE_BYTES + 3) return 'big';
  let bin;
  try { bin = atob(b64); } catch { return null; }
  if (bin.length > MAX_IMAGE_BYTES) return 'big';
  if (bin.length < 3 || bin.charCodeAt(0) !== 0xff || bin.charCodeAt(1) !== 0xd8 || bin.charCodeAt(2) !== 0xff) return null;
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function handleFeedback(req, deps) {
  const { db, storage, env = {}, now = () => new Date() } = deps;
  const log = deps.log || ((line) => console.log(line));
  const t0 = Date.now();
  const origin = req.headers.get('origin') || '';
  let id = '-';
  const done = (res, note) => {
    log(`feedback id=${id} status=${res.status}${note ? ` ${note}` : ''} ms=${Date.now() - t0}`);
    return res;
  };

  const originOk = origin ? ALLOWED_ORIGINS.includes(origin) : env.ONEBASE_ALLOW_NO_ORIGIN === '1';
  if (!originOk) return done(fail(403, 'forbidden_origin', 'This origin may not send feedback.', origin));

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (req.method !== 'POST') return done(fail(405, 'bad_request', 'Use POST.', origin));

  const ct = req.headers.get('content-type') || '';
  if (!ct.toLowerCase().includes('application/json')) return done(fail(400, 'bad_request', 'Send JSON.', origin));
  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > MAX_BODY_CHARS) return done(fail(413, 'too_large', 'That report is too large.', origin));
  let raw;
  try { raw = await req.text(); } catch { return done(fail(400, 'bad_request', 'Could not read the request.', origin)); }
  if (raw.length > MAX_BODY_CHARS) return done(fail(413, 'too_large', 'That report is too large.', origin));
  let b;
  try { b = JSON.parse(raw); } catch { return done(fail(400, 'bad_request', 'Body is not valid JSON.', origin)); }
  if (!isObj(b)) return done(fail(400, 'bad_request', 'Body must be a JSON object.', origin));

  if (typeof b.id !== 'string' || !UUID_RE.test(b.id)) return done(fail(400, 'bad_request', 'id must be a uuid.', origin));
  id = b.id.toLowerCase();
  if (!KINDS.includes(b.kind)) return done(fail(400, 'bad_request', 'kind must be bug, idea or other.', origin));
  if (typeof b.note !== 'string' || !b.note.trim() || b.note.length > MAX_NOTE) {
    return done(fail(400, 'bad_request', `note must be 1 to ${MAX_NOTE} characters.`, origin));
  }
  let context = {};
  if (b.context != null) {
    if (!isObj(b.context)) return done(fail(400, 'bad_request', 'context must be an object.', origin));
    context = b.context;
    if (new TextEncoder().encode(JSON.stringify(context)).length > MAX_CONTEXT_BYTES) {
      return done(fail(413, 'too_large', 'context is too large.', origin));
    }
  }
  if (b.device != null && !isObj(b.device)) return done(fail(400, 'bad_request', 'device must be an object.', origin));
  const images = b.images == null ? [] : b.images;
  if (!Array.isArray(images) || images.length > MAX_IMAGES) return done(fail(400, 'bad_request', `At most ${MAX_IMAGES} images.`, origin));
  const decoded = [];
  for (const im of images) {
    const bytes = decodeJpeg(im);
    if (bytes === 'big') return done(fail(413, 'too_large', 'A picture is over 5 MB.', origin));
    if (!bytes) return done(fail(400, 'bad_request', 'Pictures must be JPEG.', origin));
    decoded.push(bytes);
  }

  try {
    const cfg = (await db.config()) || {};
    if (cfg.feedback_enabled === false) return done(fail(503, 'paused', 'Feedback is paused right now.', origin));

    const day = utcDay(now());
    const limit = Number.isFinite(Number(cfg.feedback_per_ip_per_day)) ? Number(cfg.feedback_per_ip_per_day) : 20;
    const subject = await saltedHash(clientIp(req), env.ONEBASE_HASH_SALT || '');
    const count = await db.bump(day, 'feedback_ip', subject, 1);
    if (count > limit) return done(fail(429, 'rate_limited', 'Too many reports from this network today.', origin));

    const paths = [];
    for (let n = 0; n < decoded.length; n++) {
      const path = `${day}/${id}-${n + 1}.jpg`;
      const { error } = (await storage.upload(path, decoded[n], 'image/jpeg')) || {};
      if (error) {
        const dup = String(error.statusCode) === '409' || /already exists|duplicate/i.test(String(error.message || ''));
        if (!dup) return done(fail(502, 'upstream', 'Could not store a picture.', origin), 'storage');
      }
      paths.push(path);
    }

    const row = {
      id,
      kind: b.kind,
      note: b.note,
      app_version: text(b.app_version, 40),
      interface_name: text(b.interface_name, 200),
      screen: text(b.screen, 200),
      context,
      image_paths: paths,
      device: isObj(b.device) ? b.device : {},
    };
    const { error } = (await db.insert(row)) || {};
    if (error && error.code !== '23505') return done(fail(502, 'upstream', 'Could not save the report.', origin), 'insert');
    return done(json(200, { ok: true, id }, origin));
  } catch {
    return done(fail(500, 'server', 'Something went wrong.', origin), 'exception');
  }
}
