// Supabase Edge Function: feedback. Deploy with verify_jwt = false (it does its own checks).
// Secrets: none required. ONEBASE_HASH_SALT is optional (else the server-only ops_secret table). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are
// provided automatically by Supabase. Optional ONEBASE_ALLOW_NO_ORIGIN=1 for curl testing.
// @ts-nocheck
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { handleFeedback } from './handler.js';

const sb = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const deps = {
  db: {
    async config() {
      const { data, error } = await sb.from('ops_config').select('feedback_enabled, feedback_per_ip_per_day').eq('id', 1).maybeSingle();
      if (error) throw new Error('config');
      return data || {};
    },
    async bump(day, scope, subject, n) {
      const { data, error } = await sb.rpc('bump_usage', { p_day: day, p_scope: scope, p_subject: subject, p_new: n });
      if (error) throw new Error('bump');
      const row = Array.isArray(data) ? data[0] : data;
      return Number(row && row.new_count);
    },
    async insert(row) {
      const { error } = await sb.from('feedback').insert(row);
      return { error: error ? { code: error.code, message: error.message } : null };
    },
  },
  storage: {
    async upload(path, bytes, contentType) {
      const { error } = await sb.storage.from('feedback').upload(path, bytes, { contentType, upsert: false });
      return { error: error ? { statusCode: error.statusCode, message: error.message } : null };
    },
  },
  env: {
    ONEBASE_HASH_SALT: Deno.env.get('ONEBASE_HASH_SALT') || '',
    ONEBASE_ALLOW_NO_ORIGIN: Deno.env.get('ONEBASE_ALLOW_NO_ORIGIN') || '',
  },
  now: () => new Date(),
};

// The salt comes from the ONEBASE_HASH_SALT secret, or else from the server-only ops_secret table.
let saltReady = null;
async function ensureSalt() {
  if (deps.env.ONEBASE_HASH_SALT) return;
  saltReady ||= sb.from('ops_secret').select('hash_salt').eq('id', 1).maybeSingle()
    .then(({ data }) => { deps.env.ONEBASE_HASH_SALT = (data && data.hash_salt) || ''; });
  await saltReady;
}

Deno.serve(async (req) => { await ensureSalt(); return handleFeedback(req, deps); });
