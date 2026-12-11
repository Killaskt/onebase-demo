// Free AI function. Deploy with verify_jwt = false (the app has no Supabase login).
// Secrets: ANTHROPIC_API_KEY (or ONEBASE-ANTHROPIC-API-KEY, the name in use); optional ONEBASE_HASH_SALT (else the ops_secret table), TURNSTILE_SECRET, optional ONEBASE_ALLOW_NO_ORIGIN.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. Logic lives in handler.js.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { handleAi } from './handler.js';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const db = {
  async getConfig() {
    const { data, error } = await sb.from('ops_config').select('*').eq('id', 1).single();
    if (error) throw error;
    return data;
  },
  async monthCost(day: string, scope = 'global', subject = 'global') {
    const { data, error } = await sb.rpc('month_cost', { p_day: day, p_scope: scope, p_subject: subject });
    if (error) throw error;
    return Number(data) || 0;
  },
  async getUsage(day: string, scope: string, subject: string) {
    const { data, error } = await sb.from('usage_daily').select('*').eq('day', day).eq('scope', scope).eq('subject', subject).maybeSingle();
    if (error) throw error;
    return data;
  },
  // TEMPORARY (remove before launch): tester refill, see docs/ai-server.md.
  async resetDeviceMonth(day: string, subject: string) {
    const { error } = await sb.rpc('reset_device_month', { p_day: day, p_subject: subject });
    if (error) throw error;
  },
  async bump(a: Record<string, unknown>) {
    const { data, error } = await sb.rpc('bump_usage', {
      p_day: a.day, p_scope: a.scope, p_subject: a.subject,
      p_new: a.new, p_edit: a.edit, p_in: a.input, p_out: a.output, p_cost: a.cost,
      // p_chat exists after migration 20261208_free_chat.sql; builds keep working without it.
      ...(a.chat ? { p_chat: a.chat } : {}),
    });
    if (error) throw error;
    return Array.isArray(data) ? data[0] : data;
  },
};

const env = {
  // The owner saved the key as ONEBASE-ANTHROPIC-API-KEY; ANTHROPIC_API_KEY also works.
  ANTHROPIC_API_KEY: Deno.env.get('ANTHROPIC_API_KEY') || Deno.env.get('ONEBASE-ANTHROPIC-API-KEY') || '',
  ONEBASE_HASH_SALT: Deno.env.get('ONEBASE_HASH_SALT') ?? '',
  TURNSTILE_SECRET: Deno.env.get('TURNSTILE_SECRET') ?? '',
  ONEBASE_ALLOW_NO_ORIGIN: Deno.env.get('ONEBASE_ALLOW_NO_ORIGIN') ?? '',
};
// The salt comes from the ONEBASE_HASH_SALT secret, or else from the server-only ops_secret table.
let saltReady: Promise<void> | null = null;
async function ensureSalt() {
  if (env.ONEBASE_HASH_SALT) return;
  saltReady ||= sb.from('ops_secret').select('hash_salt').eq('id', 1).maybeSingle()
    .then(({ data }) => { env.ONEBASE_HASH_SALT = (data && data.hash_salt) || ''; });
  await saltReady;
}

Deno.serve(async (req: Request) => {
  await ensureSalt();
  return handleAi(req, { db, env, fetch: (...a: Parameters<typeof fetch>) => fetch(...a), now: () => new Date() });
});
