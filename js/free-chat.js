// Free agent chat, summary-only mode (0.7.2). For people without their own key, when free AI is on: the chat runs
// over the free OneBase server (supabase/functions/ai, kind 'chat'), which holds the owner's key and counts every
// request against the same per-device free-AI cap as builds.
//
// What leaves the device (decision D1, approved privacy wording in #20): interface names, table and column names,
// row COUNTS, the names of summary tools, what the person types, and the numbers those tools return. Never row
// values. Summary tools are aggregate (one number) and navigate (opens a screen); every read still asks first.
// Row reads and changes are not offered: the agent can only point the person to adding their own key (D1, D8).
// The server checks all of this again and refuses anything else (../supabase/functions/_shared/chat.js).
import { aiEndpoint } from './ai-config.js';
import { deviceId } from './agent.js';
import { recordAiUsage, markFreeCapped, noteFreeReply } from './ai-usage.js';
import { trimHistory, estimateTokens, CHAT_MODEL } from './chat.js';
import { BUCKETS, COMPARE_AGGS, RANGE_MIN, RANGE_MAX } from './insight.js';

// Must match CHAT_MARKER in supabase/functions/_shared/chat.js (a unit test checks it).
export const CHAT_MARKER = 'OneBase free chat (summaries only).';
export const FREE_OPS = ['aggregate', 'navigate'];
export const FREE_USER_TEXT_MAX = 2000;
const TIMEOUT_MS = 60000;

// The fixed system prompt of the free chat. Its SHA-256 goes in ops_config.allowed_prompt_hashes
// (tests/eval/prompt-hash.mjs --chat prints it).
export const FREE_CHAT_SYSTEM = `${CHAT_MARKER}
You are the assistant inside OneBase, a phone app where a person's data lives in one database on their device and small "interfaces" (apps) sit on top of it. This is the free chat: you get only a summary of the installed interfaces (names, tables, column names and kinds, row counts) and summary tools that each return one number or open a screen. You never see rows and cannot read, add, change or delete them yourself.

How to work:
- Answer from the summary when you can, or call a summary tool. The person allows each tool first. If a tool result says it was denied, do not retry it.
- If the person wants to see or list entries, read row values, or add, change or delete anything, call onebase__needs_own_key once with what they asked for, then say in one sentence that adding their own Claude key lets the agent read or change rows. Never pretend you did it.
- To make a new interface, call onebase__build_interface; to change one, call onebase__edit_interface. Pass the person's request in their words. The person confirms first and the builder does the rest; never write specs or code. An interface marked [on screen] is the one they are using: a change they ask for is a change to it.
- To compare two interfaces over time ("does X affect Y"), call onebase__compare. It returns totals and a correlation, never rows.
- To see the summary tools of an interface that is not on screen, call onebase__list_tools.
- Be brief: one or two short sentences, plain words, no markdown tables. Numbers come from the summary or a tool; never guess.`;

export const FREE_CHAT_LINE = 'Free chat sees summaries only: interface names, columns and row counts. It can\'t read or change your rows. Add your own key for that.';
export const OWN_KEY_LINE = 'Add your own key to let the agent read or change rows. Free chat sees summaries only (names, columns and counts).';

// Which chat a message goes to: 'own' (own key, full chat), 'free' (no key, free AI on and not turned down this
// session: summary-only server chat) or 'scripted' (on-device examples, nothing sent).
export const chatPath = ({ key, serverOn, down = false }) => (key ? 'own' : serverOn && !down ? 'free' : 'scripted');

export const isFreeTool = (t) => FREE_OPS.includes(t.op) && t.rows !== true;

// Built-in tools of the free chat. onebase__needs_own_key lets the model say plainly that a row read or change needs
// the person's own key, and the app shows the message. Build and edit hand the request to the builder (the person
// confirms first), and onebase__compare returns totals and a correlation: none of them carries rows.
// The server takes only plain schemas (no descriptions, no type lists, string enums only, at most 40 of them), so
// these definitions are written to fit supabase/functions/_shared/chat.js checkTools.
export function freeBuiltinTools(ifaceIds) {
  const ids = ifaceIds.length ? { type: 'string', enum: ifaceIds.slice(0, 40) } : { type: 'string', maxLength: 64 };
  return [
    { name: 'onebase__list_tools', op: 'list_tools', description: 'Load the summary tools of one installed interface so you can use them on the next step.', input_schema: { type: 'object', properties: { interface: ids }, required: ['interface'], additionalProperties: false } },
    { name: 'onebase__needs_own_key', op: 'needs_own_key', description: 'Call when the person asks to see rows or to add, change or delete data. The app tells them how to add their own key.', input_schema: { type: 'object', properties: { want: { type: 'string', enum: ['read_rows', 'change'] }, interface: ids }, required: ['want'], additionalProperties: false } },
    { name: 'onebase__build_interface', op: 'build', description: 'Hand a request for a NEW interface to the OneBase builder. The person confirms first.', input_schema: { type: 'object', properties: { request: { type: 'string', maxLength: 500 } }, required: ['request'], additionalProperties: false } },
    { name: 'onebase__edit_interface', op: 'edit', description: 'Hand a change to an existing interface to the OneBase builder. The person confirms first.', input_schema: { type: 'object', properties: { interface: ids, request: { type: 'string', maxLength: 500 } }, required: ['interface', 'request'], additionalProperties: false } },
    freeCompareTool(),
  ];
}

// onebase__compare for the free server: the same plan as the own-key definition (js/chat.js compareTool), flattened to
// what checkTools accepts: no schema descriptions, no type list (value is simply left out for a count), lag as a
// 0..1 number instead of an enum, interface as a plain string (the app checks it against the installed apps).
export const COMPARE_DESCRIPTION = 'Correlate two apps over time. a = suspected cause, b = effect; lag 1 reads b in the NEXT bucket. Number columns only, never text; date columns for dates. If it does not fit, say so. Totals only, no rows.';
export function freeCompareTool() {
  const side = {
    type: 'object', additionalProperties: false, required: ['interface', 'slot', 'date', 'agg'],
    properties: {
      interface: { type: 'string', maxLength: 64 }, slot: { type: 'string', maxLength: 64 }, date: { type: 'string', maxLength: 64 },
      value: { type: 'string', maxLength: 64 }, agg: { type: 'string', enum: COMPARE_AGGS },
    },
  };
  return {
    name: 'onebase__compare', op: 'compare', description: COMPARE_DESCRIPTION,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['a', 'b', 'bucket'],
      properties: {
        a: side, b: side, bucket: { type: 'string', enum: BUCKETS },
        lag: { type: 'integer', minimum: 0, maximum: 1 }, range_days: { type: 'integer', minimum: RANGE_MIN, maximum: RANGE_MAX },
      },
    },
  };
}
// A compare result as the free server takes it: under its 4000 character limit, dropping the oldest bucket pairs if needed.
export function fitCompareForFree(out, max = 3800) {
  const o = { ...out, series: [...(out.series || [])] };
  while (JSON.stringify(o).length > max && o.series.length) o.series.shift();
  return o;
}
// A summary tool as the free server takes it: the definition plus its op (the server allows summary ops only).
export const freeToolDefinition = (def, tool) => ({ ...def, op: tool.op });

// The structured summary sent to the server: interfaceSummary() output with only summary tools named, a count of
// the tools that need the person's own key, and column strings clipped to the server's limit.
export function freeSummary(summary, tools, { onScreen = false } = {}) {
  const free = tools.filter(isFreeTool);
  return {
    ...(onScreen ? { onScreen: true } : {}),
    id: summary.id, name: summary.name, about: summary.about || '',
    tables: summary.tables.map((t) => ({ slot: t.slot, table: t.table, access: t.access, rows: Number.isInteger(t.rows) ? t.rows : null, columns: t.columns.map((c) => String(c).slice(0, 160)) })),
    tools: summary.toolsOff ? [] : free.map((t) => t.qualified),
    toolsOff: !!summary.toolsOff,
    ownKeyTools: summary.toolsOff ? 0 : tools.length - free.length,
  };
}

const clipUser = (m) => (m.role === 'user' && typeof m.content === 'string' ? { ...m, content: m.content.slice(0, FREE_USER_TEXT_MAX) } : m);
export function freeChatBody({ summary, messages, tools }) {
  return {
    kind: 'chat',
    model: CHAT_MODEL,
    effort: 'low',
    device: deviceId(),
    system: FREE_CHAT_SYSTEM,
    summary,
    tools,
    messages: trimHistory(messages).map(clipUser),
  };
}

// Server error codes -> what the chat says. `fallback`: switch to scripted replies for this session.
export const FREE_ERRORS = {
  device_cap: { text: 'This month\'s free AI on this device is used up. Add your own key to keep going.', fallback: true },
  rate_limited: { text: 'Today\'s free chat on this device is used up. Add your own key to keep going, or try again tomorrow.', fallback: true },
  over_budget: { text: 'Free AI is paused for today. Add your own key to keep going, or try again tomorrow.', fallback: true },
  paused: { text: 'Free AI is paused right now. Your apps and data work as normal.', fallback: true },
  prompt_not_allowed: { text: 'Free chat isn\'t available on the server yet.', fallback: true },
  model_not_allowed: { text: 'Free chat isn\'t available on the server yet.', fallback: true },
  bad_request: { text: 'Free chat isn\'t available on the server yet.', fallback: true },
  tool_not_allowed: { text: 'Free chat isn\'t available on the server yet.', fallback: true },
  rows_not_allowed: { text: 'Free chat gets summaries only.', fallback: true },
  step_cap: { text: 'I stopped to keep this short. Ask again if you want more.', fallback: false },
  too_large: { text: 'That chat got too long for free chat. Start a new chat.', fallback: false },
};
const freeError = (code, status) => {
  const e = FREE_ERRORS[code] || { text: `Free AI returned an error (${status}). Try again in a moment.`, fallback: false };
  return Object.assign(new Error(e.text), { final: true, code: code || null, fallback: e.fallback });
};

// One step over the free server. The reply is plain JSON: { content, stop_reason, usage }.
export async function freeChatRequest(body, { signal } = {}) {
  const url = aiEndpoint();
  if (!url) throw Object.assign(new Error('Free AI is off.'), { final: true, fallback: true, code: 'off' });
  const ctl = new AbortController();
  let byUser = false;
  const onAbort = () => { byUser = true; ctl.abort(); };
  if (signal) { if (signal.aborted) throw Object.assign(new Error('Stopped'), { name: 'AbortError' }); signal.addEventListener('abort', onAbort, { once: true }); }
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    noteFreeReply(res); // this device's share of the free month (My Base)
    let data = null;
    try { data = JSON.parse(await res.text()); } catch { /* not JSON */ }
    if (!res.ok) {
      const code = data && data.error && data.error.code;
      if (code === 'device_cap') markFreeCapped();
      throw freeError(code, res.status);
    }
    if (!data || !Array.isArray(data.content)) throw freeError(null, res.status);
    if (data.usage) recordAiUsage({ path: 'free', model: body.model, usage: data.usage }); // counted on this phone for My Base
    return { content: data.content, stop: data.stop_reason || null, usage: data.usage || {} };
  } catch (e) {
    if (byUser) throw Object.assign(new Error('Stopped'), { name: 'AbortError' });
    if (e && e.final) throw e;
    throw Object.assign(new Error('Couldn\'t reach free AI. Check your connection and try again.'), { final: true, fallback: false });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export const FREE_TRANSPORT = { body: freeChatBody, send: (body, o) => freeChatRequest(body, o) };
export { estimateTokens };

// SHA-256 (hex) of FREE_CHAT_SYSTEM, for ops_config.allowed_prompt_hashes.
export async function freeChatPromptHash() {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(FREE_CHAT_SYSTEM));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
