// Shared by the opt-in evals that go through the free server (EVAL_SERVER=1): points the agent at the server
// endpoint with the app's origin header and, optionally, overrides the model and device id of each request
// (the agent always sends the free model for its kind (freeModelFor) and a random device id) and reads the token usage from the SSE stream.
// Never in CI. No key is used or needed.
import { AI_SERVER } from '../../js/ai-config.js';

// Free-server prices in USD per million tokens (ops_config.model_prices; Haiku is 1/20 of Sonnet).
export const MODELS = {
  sonnet: { id: 'claude-sonnet-5-5', in: 2, out: 10 },
  haiku: { id: 'claude-haiku-5-5', in: 0.1, out: 0.5 },
  // Only priced on the server for an eval window (docs/toolkit-v2-implementation.md "0.18.0 comparison run").
  opus: { id: 'claude-opus-5-5', in: 4, out: 20 },
};
export const costOf = (modelKey, input, output) => (input * MODELS[modelKey].in + output * MODELS[modelKey].out) / 1e6;

// opts: { model: 'haiku'|'sonnet'|'opus'|undefined (undefined leaves the agent's own choice), device: () => string|undefined }
export function installServerFetch({ model, device } = {}) {
  if (model && !MODELS[model]) throw new Error(`unknown model "${model}" (use ${Object.keys(MODELS).join(' or ')})`);
  globalThis.__obAiConfig = { endpoint: AI_SERVER.endpoint };
  const realFetch = globalThis.fetch.__real || globalThis.fetch;
  const state = { model, device, calls: [], pending: [] };
  const wrapped = async (url, init = {}) => {
    if (String(url) !== AI_SERVER.endpoint) return realFetch(url, init);
    let body = init.body;
    let sent = 'sonnet';
    try {
      const o = JSON.parse(body);
      if (state.model) o.model = MODELS[state.model].id;
      if (state.device && state.device()) o.device = state.device();
      sent = Object.keys(MODELS).find((k) => MODELS[k].id === o.model) || 'sonnet';
      body = JSON.stringify(o);
    } catch { /* leave as is */ }
    const res = await realFetch(url, { ...init, body, headers: { ...(init.headers || {}), origin: 'https://killaskt.github.io' } });
    const call = { model: sent, status: res.status, input: 0, output: 0 };
    state.calls.push(call);
    if (res.ok && res.body) {
      const clone = res.clone();
      state.pending.push((async () => {
        const text = await clone.text();
        for (const block of text.split(/\r?\n\r?\n/)) {
          const line = block.split(/\r?\n/).find((l) => l.startsWith('data:'));
          if (!line) continue;
          let d; try { d = JSON.parse(line.slice(5)); } catch { continue; }
          if (d.type === 'message_start' && d.message && d.message.usage) {
            const u = d.message.usage;
            call.input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
          } else if (d.type === 'message_delta' && d.usage && d.usage.output_tokens != null) call.output = d.usage.output_tokens;
        }
      })().catch(() => {}));
    }
    return res;
  };
  wrapped.__real = realFetch;
  globalThis.fetch = wrapped;
  return {
    setModel: (m) => { state.model = m; },
    // Usage of every request since the last take(): { calls, input, output, cost }.
    async take() {
      await Promise.all(state.pending.splice(0));
      const calls = state.calls.splice(0);
      return {
        calls: calls.length,
        input: calls.reduce((n, c) => n + c.input, 0),
        output: calls.reduce((n, c) => n + c.output, 0),
        cost: calls.reduce((n, c) => n + costOf(c.model, c.input, c.output), 0),
        statuses: calls.map((c) => c.status),
      };
    },
  };
}
