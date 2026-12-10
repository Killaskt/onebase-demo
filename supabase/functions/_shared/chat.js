// Free agent chat (kind: 'chat') for people without their own key: summaries only, no rows, no writes
// (decisions D1 and D8, settled 2026-12-07; built for launch 2026-12-08). Plain JavaScript with Web APIs
// only, so it runs in Supabase's Deno runtime and in Node tests (tests/unit/server-chat.test.mjs).
//
// What the app may send: a structured summary of its interfaces (names, tables, columns, row COUNTS, tool
// names), tool definitions for summary tools (aggregate, navigate, list_tools, needs_own_key), the build and edit
// hand-off tools and onebase__compare (docs/unified-agent.md), the user's typed messages, and tool results of
// those summary shapes (a hand-off result is a short status, a compare result is the aggregate shape of
// js/insight.js runCompare). Anything carrying rows, or any other tool, is
// refused before Anthropic is called. The reply is read in full (no streaming) and filtered: only text and
// tool calls to the tools the request offered are passed back.

import { appUsage } from './cost.js';

export const CHAT_MODEL = 'claude-haiku-5-5';
// The free chat system prompt must start with this line (and its SHA-256 must be in allowed_prompt_hashes).
// The builder kinds (new, edit) refuse a prompt that starts with it, so neither prompt works for the other kind.
export const CHAT_MARKER = 'OneBase free chat (summaries only).';
export const CHAT_MAX_BODY = 64 * 1024; // far below Haiku's 100k-token price tier
export const CHAT_MAX_TOKENS = 1024; // output tokens per request
export const CHAT_MAX_STEPS = 5; // model requests per typed message
export const CHAT_MAX_MESSAGES = 24; // trimmed history (12) plus tool rounds
export const CHAT_MAX_TOOLS = 24;
export const CHAT_PER_DAY = 30; // typed chat messages per device per UTC day (an IP gets ip_multiplier times this)
export const CHAT_RESPONSE_MAX = 16 * 1024;
export const USER_TEXT_MAX = 2000;
export const REPLY_TEXT_MAX = 4000;
export const ERROR_TEXT_MAX = 400;
export const FREE_OPS = ['aggregate', 'navigate', 'list_tools', 'needs_own_key', 'build', 'edit', 'compare'];
// The three built-in tools that are not summary tools. Each op belongs to exactly one tool name.
export const BUILTIN_OP_NAMES = { build: 'onebase__build_interface', edit: 'onebase__edit_interface', compare: 'onebase__compare' };
export const TOOL_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const SCHEMA_KEYS = ['type', 'properties', 'required', 'enum', 'minimum', 'maximum', 'maxLength', 'format', 'additionalProperties'];
const ACCESS = ['read', 'write', 'delete'];

class ChatError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const bad = (m) => { throw new ChatError('bad_request', m); };
const rowsRefused = () => { throw new ChatError('rows_not_allowed', 'Free chat gets summaries only. Row data is refused; add your own key for that.'); };

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, max, what, { empty = false, line = true } = {}) => {
  if (typeof v !== 'string' || (!empty && !v) || v.length > max || (line && /[\r\n]/.test(v))) bad(`Invalid ${what}.`);
  return v;
};
const onlyKeys = (o, keys, what) => {
  for (const k of Object.keys(o)) {
    if (!keys.includes(k)) { if (/^(rows?|values?|data|records|items|sample)$/i.test(k)) rowsRefused(); bad(`Unknown field ${what}.${k}.`); }
  }
};

// ---------- the summary (names, schema and counts only) ----------
export function checkSummary(summary) {
  if (!Array.isArray(summary) || summary.length > 40) bad('Invalid summary.');
  return summary.map((s) => {
    if (!isObj(s)) bad('Invalid summary.');
    onlyKeys(s, ['id', 'name', 'about', 'tables', 'tools', 'toolsOff', 'ownKeyTools', 'onScreen'], 'summary');
    if (!Array.isArray(s.tables) || s.tables.length > 12) bad('Invalid summary tables.');
    const tables = s.tables.map((t) => {
      if (!isObj(t)) bad('Invalid summary table.');
      onlyKeys(t, ['slot', 'table', 'access', 'rows', 'columns'], 'table');
      // `rows` is a COUNT. Anything else under that name is row data.
      if (t.rows !== null && t.rows !== undefined && !(Number.isInteger(t.rows) && t.rows >= 0)) rowsRefused();
      if (!Array.isArray(t.columns) || t.columns.length > 40) bad('Invalid columns.');
      return {
        slot: str(t.slot, 64, 'slot'), table: str(t.table, 64, 'table'),
        access: ACCESS.includes(t.access) ? t.access : bad('Invalid access.'),
        rows: t.rows == null ? null : t.rows,
        columns: t.columns.map((c) => { if (isObj(c) || Array.isArray(c)) rowsRefused(); return str(c, 160, 'column'); }),
      };
    });
    const tools = s.tools == null ? [] : s.tools;
    if (!Array.isArray(tools) || tools.length > 48 || !tools.every((n) => typeof n === 'string' && TOOL_NAME_RE.test(n))) bad('Invalid summary tools.');
    const ownKeyTools = s.ownKeyTools == null ? 0 : s.ownKeyTools;
    if (!Number.isInteger(ownKeyTools) || ownKeyTools < 0 || ownKeyTools > 48) bad('Invalid summary.');
    return {
      id: str(s.id, 64, 'id'), name: str(s.name, 60, 'name'), about: s.about == null ? '' : str(s.about, 120, 'about', { empty: true }),
      tables, tools, toolsOff: s.toolsOff === true, ownKeyTools, onScreen: s.onScreen === true,
    };
  });
}

// The summary block the model sees, written by the server from the checked summary (never free text).
export function summaryBlock(summaries) {
  const lines = ['Installed interfaces (summary only: names, columns and row counts; no row values):'];
  for (const s of summaries) {
    lines.push(`- id ${s.id}: ${s.name}${s.about ? ` (${s.about})` : ''}${s.onScreen ? ' [on screen]' : ''}`);
    for (const t of s.tables) lines.push(`  table ${t.table} (slot ${t.slot}, ${t.access}${t.rows == null ? '' : `, ${t.rows} rows`}): ${t.columns.join(', ')}`);
    if (s.toolsOff) lines.push('  tools: off (the person has not turned them on)');
    else lines.push(`  summary tools: ${s.tools.length ? s.tools.join(', ') : 'none'}${s.ownKeyTools ? `; ${s.ownKeyTools} more need the person's own key (row reads or changes)` : ''}`);
  }
  if (!summaries.length) lines.push('- none');
  return lines.join('\n');
}

// ---------- tools (summary tools only) ----------
function checkSchema(s, depth = 0) {
  if (!isObj(s) || depth > 3) bad('Invalid tool schema.');
  for (const [k, v] of Object.entries(s)) {
    if (!SCHEMA_KEYS.includes(k)) bad('Invalid tool schema.');
    if (k === 'properties') {
      if (!isObj(v) || Object.keys(v).length > 12) bad('Invalid tool schema.');
      for (const [pk, pv] of Object.entries(v)) { if (!TOOL_NAME_RE.test(pk)) bad('Invalid tool schema.'); checkSchema(pv, depth + 1); }
    } else if (k === 'enum') {
      if (!Array.isArray(v) || v.length > 40 || !v.every((x) => typeof x === 'string' && x.length <= 80)) bad('Invalid tool schema.');
    } else if (k === 'required') {
      if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) bad('Invalid tool schema.');
    } else if (k === 'additionalProperties') {
      if (v !== false) bad('Invalid tool schema.');
    } else if (['minimum', 'maximum', 'maxLength'].includes(k)) {
      if (typeof v !== 'number' || !Number.isFinite(v)) bad('Invalid tool schema.');
    } else if (typeof v !== 'string' || v.length > 16) bad('Invalid tool schema.');
  }
}
export function checkTools(tools) {
  if (tools == null) return [];
  if (!Array.isArray(tools) || tools.length > CHAT_MAX_TOOLS) bad('Too many tools.');
  const seen = new Set();
  return tools.map((t) => {
    if (!isObj(t)) bad('Invalid tool.');
    onlyKeys(t, ['name', 'description', 'input_schema', 'op'], 'tool');
    if (!FREE_OPS.includes(t.op)) throw new ChatError('tool_not_allowed', 'Free chat offers summary tools only. Row reads and changes need your own key.');
    if (typeof t.name !== 'string' || !TOOL_NAME_RE.test(t.name) || seen.has(t.name)) bad('Invalid tool name.');
    // Hand-off and compare are allowed only as the one built-in tool each op belongs to, and under no other op.
    const builtIn = Object.entries(BUILTIN_OP_NAMES).find(([, n]) => n === t.name);
    if (builtIn ? builtIn[0] !== t.op : BUILTIN_OP_NAMES[t.op]) throw new ChatError('tool_not_allowed', 'Free chat offers summary tools only. Row reads and changes need your own key.');
    seen.add(t.name);
    str(t.description, 240, 'tool description');
    checkSchema(t.input_schema);
    if (t.input_schema.type !== 'object' || JSON.stringify(t.input_schema).length > 2048) bad('Invalid tool schema.');
    return { name: t.name, description: t.description, input_schema: t.input_schema, op: t.op };
  });
}

// ---------- tool results: summary shapes only ----------
const RESULT_SHAPES = {
  aggregate: (o) => Object.keys(o).every((k) => k === 'value' || k === 'table')
    && (o.value === null || (typeof o.value === 'number' && Number.isFinite(o.value)))
    && (o.table === undefined || (typeof o.table === 'string' && o.table.length <= 64)),
  navigate: (o) => Object.keys(o).every((k) => k === 'ok' || k === 'screen') && o.ok === true && typeof o.screen === 'string' && o.screen.length <= 64,
  list_tools: (o) => Object.keys(o).every((k) => k === 'interface' || k === 'tools') && typeof o.interface === 'string' && o.interface.length <= 64
    && Array.isArray(o.tools) && o.tools.length <= CHAT_MAX_TOOLS
    && o.tools.every((t) => isObj(t) && Object.keys(t).every((k) => k === 'name' || k === 'description')
      && typeof t.name === 'string' && TOOL_NAME_RE.test(t.name) && typeof t.description === 'string' && t.description.length <= 240),
  needs_own_key: (o) => Object.keys(o).every((k) => k === 'shown') && o.shown === true,
  // A hand-off to the builder: a status word and nothing else. The request text never comes back.
  build: (o) => handoffShape(o),
  edit: (o) => handoffShape(o),
  compare: (o) => compareShape(o),
};
export const HANDOFF_STATUS = ['handed_off', 'asked_person'];
const handoffShape = (o) => Object.keys(o).length === 1 && HANDOFF_STATUS.includes(o.status);

// "Ask your life" (js/insight.js runCompare): an echo of the plan, the statistics and at most 30 bucket pairs, numbers
// and fixed words only. Every field is checked; anything extra, or free text, is refused as rows.
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const numOrNull = (v) => v === null || num(v);
const word = (v, max = 64) => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\r\n]/.test(v);
const bucketKeyOk = (v) => typeof v === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(v);
const COMPARE_AGGS = ['sum', 'avg', 'count', 'max', 'min'];
const COMPARE_KEYS = ['ok', 'a', 'b', 'bucket', 'lag', 'window', 'pairs', 'r', 'strength', 'direction', 'b_mean_when_a_high', 'b_mean_when_a_low', 'caveats', 'series'];
const sideShape = (s) => isObj(s) && Object.keys(s).every((k) => ['interface', 'slot', 'date', 'value', 'agg'].includes(k))
  && word(s.interface) && word(s.slot) && word(s.date) && (s.value == null || word(s.value)) && COMPARE_AGGS.includes(s.agg);
function compareShape(o) {
  return Object.keys(o).every((k) => COMPARE_KEYS.includes(k)) && o.ok === true
    && sideShape(o.a) && sideShape(o.b)
    && ['day', 'week', 'month'].includes(o.bucket) && (o.lag === 0 || o.lag === 1)
    && isObj(o.window) && Object.keys(o.window).every((k) => k === 'from' || k === 'to_before') && bucketKeyOk(o.window.from) && bucketKeyOk(o.window.to_before)
    && Number.isInteger(o.pairs) && o.pairs >= 0 && o.pairs <= 400
    && numOrNull(o.r) && (o.r === null || Math.abs(o.r) <= 1)
    && (o.strength === null || ['none', 'weak', 'moderate', 'strong'].includes(o.strength))
    && (o.direction === null || ['positive', 'negative'].includes(o.direction))
    && numOrNull(o.b_mean_when_a_high) && numOrNull(o.b_mean_when_a_low)
    && Array.isArray(o.caveats) && o.caveats.length <= 6 && o.caveats.every((c) => typeof c === 'string' && c.length <= 200 && !/[\r\n]/.test(c))
    && Array.isArray(o.series) && o.series.length <= 30
    && o.series.every((p) => isObj(p) && Object.keys(p).every((k) => k === 'bucket' || k === 'a' || k === 'b') && bucketKeyOk(p.bucket) && num(p.a) && num(p.b));
}
export function checkToolResult(content, op) {
  if (typeof content !== 'string' || content.length > 4000) rowsRefused();
  let o;
  try { o = JSON.parse(content); } catch { rowsRefused(); }
  if (!isObj(o)) rowsRefused();
  const fits = op === '*' ? Object.values(RESULT_SHAPES).some((f) => f(o)) : !!(RESULT_SHAPES[op] && RESULT_SHAPES[op](o));
  if (!fits) rowsRefused();
  return content;
}

// ---------- messages ----------
const isPlainUser = (m) => m.role === 'user' && (typeof m.content === 'string' || m.content.every((b) => b.type === 'text'));
export function checkMessages(messages, tools) {
  if (!Array.isArray(messages) || !messages.length || messages.length > CHAT_MAX_MESSAGES) bad('Invalid messages.');
  const opOf = new Map(tools.map((t) => [t.name, t.op]));
  const pending = new Map(); // tool_use id -> op, waiting for its result
  const out = messages.map((m, i) => {
    if (!isObj(m) || (m.role !== 'user' && m.role !== 'assistant')) bad('Invalid messages.');
    onlyKeys(m, ['role', 'content'], 'message');
    if (i === 0 && !(m.role === 'user' && (typeof m.content === 'string' || Array.isArray(m.content)))) bad('Invalid messages.');
    if (typeof m.content === 'string') {
      str(m.content, m.role === 'user' ? USER_TEXT_MAX : REPLY_TEXT_MAX, 'message', { line: false });
      return { role: m.role, content: m.content };
    }
    if (!Array.isArray(m.content) || !m.content.length || m.content.length > 12) bad('Invalid messages.');
    const blocks = m.content.map((b) => {
      if (!isObj(b)) bad('Invalid message block.');
      if (b.type === 'text') {
        onlyKeys(b, ['type', 'text'], 'text');
        return { type: 'text', text: str(b.text, m.role === 'user' ? USER_TEXT_MAX : REPLY_TEXT_MAX, 'text', { line: false, empty: true }) };
      }
      if (m.role === 'assistant' && b.type === 'tool_use') {
        onlyKeys(b, ['type', 'id', 'name', 'input'], 'tool_use');
        // A call from an earlier message may name a tool that is no longer offered (another screen); its result
        // must then fit one of the summary shapes. The model can only call tools offered in this request.
        if (typeof b.name !== 'string' || !TOOL_NAME_RE.test(b.name)) throw new ChatError('tool_not_allowed', 'Free chat offers summary tools only.');
        if (!isObj(b.input) || JSON.stringify(b.input).length > 2048) bad('Invalid tool input.');
        pending.set(str(b.id, 64, 'tool id'), opOf.get(b.name) || '*');
        return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
      }
      if (m.role === 'user' && b.type === 'tool_result') {
        onlyKeys(b, ['type', 'tool_use_id', 'content', 'is_error'], 'tool_result');
        const op = pending.get(b.tool_use_id);
        if (!op) bad('A tool result has no matching tool call.');
        pending.delete(b.tool_use_id);
        if (b.is_error === true) {
          // Errors are the app's own short messages ("denied", "needs your own key"), never JSON with rows.
          if (typeof b.content !== 'string' || b.content.length > ERROR_TEXT_MAX || /^\s*[[{]/.test(b.content)) rowsRefused();
          return { type: 'tool_result', tool_use_id: b.tool_use_id, content: b.content, is_error: true };
        }
        return { type: 'tool_result', tool_use_id: b.tool_use_id, content: checkToolResult(b.content, op) };
      }
      if (/tool_result|document|image|search_result/.test(String(b.type))) rowsRefused();
      return bad('Invalid message block.');
    });
    return { role: m.role, content: blocks };
  });
  if (out[out.length - 1].role !== 'user') bad('The last message must be from the person.');
  // Steps: model requests since the last typed message.
  let last = -1;
  out.forEach((m, i) => { if (isPlainUser(m)) last = i; });
  if (last < 0) bad('Invalid messages.');
  const steps = out.slice(last).filter((m) => m.role === 'assistant').length + 1;
  if (steps > CHAT_MAX_STEPS) throw new ChatError('step_cap', 'This message used all its steps.');
  return { messages: out, newTurn: last === out.length - 1, steps };
}

// The whole request. Returns { system, tools, messages, newTurn, steps } or throws a ChatError.
export function checkChatRequest(body) {
  if (typeof body.system !== 'string' || !body.system.startsWith(CHAT_MARKER)) throw new ChatError('prompt_not_allowed', 'This version of OneBase needs an update.');
  if (body.model != null && body.model !== CHAT_MODEL) throw new ChatError('model_not_allowed', 'Free chat uses Haiku only.');
  const summary = checkSummary(body.summary);
  const tools = checkTools(body.tools);
  const { messages, newTurn, steps } = checkMessages(body.messages, tools);
  return { summary, tools, messages, newTurn, steps };
}
export const isChatError = (e) => e instanceof ChatError;

// The Anthropic request body: Haiku, no streaming, low effort, bounded output, summary as a second system block.
export function upstreamBody({ system, summary, tools, messages }, maxTokens) {
  return {
    model: CHAT_MODEL,
    max_tokens: Math.min(CHAT_MAX_TOKENS, Number(maxTokens) || CHAT_MAX_TOKENS),
    stream: false,
    output_config: { effort: 'low' },
    // cache_control on the last system block caches tools + system up to there (per conversation, as the tools vary per user).
    system: [{ type: 'text', text: system }, { type: 'text', text: summaryBlock(summary), cache_control: { type: 'ephemeral' } }],
    ...(tools.length ? { tools: tools.map(({ name, description, input_schema }) => ({ name, description, input_schema })) } : {}),
    messages,
  };
}

// What goes back to the app: text and calls to offered summary tools only, bounded in size.
export function filterReply(data, tools) {
  const names = new Set(tools.map((t) => t.name));
  const content = [];
  let size = 0;
  for (const b of (data && Array.isArray(data.content) ? data.content : [])) {
    if (!isObj(b)) continue;
    let o = null;
    if (b.type === 'text' && typeof b.text === 'string') o = { type: 'text', text: b.text.slice(0, REPLY_TEXT_MAX) };
    else if (b.type === 'tool_use' && names.has(b.name) && isObj(b.input) && JSON.stringify(b.input).length <= 2048) o = { type: 'tool_use', id: String(b.id).slice(0, 64), name: b.name, input: b.input };
    if (!o) continue;
    size += JSON.stringify(o).length;
    if (size > CHAT_RESPONSE_MAX) break;
    content.push(o);
  }
  const hasTool = content.some((b) => b.type === 'tool_use');
  let stop = data && typeof data.stop_reason === 'string' ? data.stop_reason : 'end_turn';
  if (stop === 'tool_use' && !hasTool) stop = 'end_turn';
  const u = (data && data.usage) || {};
  return { content, stop_reason: stop, usage: appUsage(u) };
}
