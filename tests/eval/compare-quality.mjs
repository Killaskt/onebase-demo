// Opt-in eval: does a REAL model (Haiku, through the free OneBase server) plan onebase__compare correctly?
//   EVAL_SERVER=1 node --import ./tests/setup.mjs tests/eval/compare-quality.mjs [--repeat] [--hints] [--only N] [--dry]
// Skipped without EVAL_SERVER and never runs when CI is set. No local key is used or needed. Costs about 4 cents a run.
//
// What it tests: the PLANNING step only. One typed question goes to the free chat exactly as the app builds it
// (FREE_CHAT_SYSTEM unchanged, the structured summary the server renders, the free built-in tools and the summary tools of
// five fixture apps) plus onebase__compare. Only the model's FIRST reply is read; no tool_result is ever sent back.
//
// TEST-ONLY WORKAROUNDS (the server refuses compare today, see docs/ask-your-life.md):
//   1. compare is declared with op 'aggregate' purely so the server forwards it (FREE_OPS has no compare op).
//   2. the server's checkTools also refuses the definition as shipped in js/chat.js: description over 240 characters,
//      a 'description' key inside the schema, a type array ['string','null'] and a number enum (lag [0, 1]). This script sends
//      the closest definition the server accepts: description cut to 240 characters, schema descriptions dropped, value
//      'string', lag as minimum 0 / maximum 1.
//      So the model does NOT see the "cause"/"effect"/lag field hints that own-key chat shows. --hints sends an
//      experimental 240-character description that carries them, to measure what a fix would buy (nothing in the app changes).
// Every captured plan is then validated with validatePlan against fixture interfaces in an in-memory sql.js database and run
// with runCompare on synthetic data with planted relationships, so plan -> engine is proven with the model's real plans.
// Device id: eval-compare-quality (the server's per-device caps apply). Budget guard: stops above MAX_COST dollars.
import { IDBFactory } from 'fake-indexeddb';
import { writeFileSync } from 'node:fs';
import * as db from '../../js/db.js';
import { validatePlan, runCompare } from '../../js/insight.js';
import { builtinTools } from '../../js/chat.js';
import { interfaceSummary, availableTools, toolDefinition } from '../../js/tools.js';
import { freeBuiltinTools, freeToolDefinition, freeSummary, isFreeTool, freeChatBody, freeChatRequest } from '../../js/free-chat.js';
import { checkChatRequest, summaryBlock } from '../../supabase/functions/_shared/chat.js';
import { AI_SERVER } from '../../js/ai-config.js';

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const REPEAT = args.includes('--repeat') || !args.includes('--no-repeat');
const HINTS = args.includes('--hints');
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',').map(Number) : null; // --only 4,5,9
const DEVICE = process.env.EVAL_DEVICE || 'eval-compare-quality';
const TODAY = '2026-12-10';
const PRICE = [1, 5]; // Haiku, USD per million tokens (input, output), as in chat-quality.mjs
const MAX_COST = 0.12;

// ---------------- fixtures: five apps ----------------
const col = (key, kind, extra = {}) => ({ key, kind, ...extra });
const agg = (name, description, slot, a, c) => ({ name, description, op: 'aggregate', slot, agg: a, ...(c ? { col: c } : {}) });
const SPECS = {
  sleep1: { name: 'Sleep log', description: 'Hours slept each night', needs: [{ slot: 'nights', access: 'read', columns: [col('day', 'date'), col('hours', 'number'), col('quality', 'text')] }],
    tools: [agg('count_nights', 'Count the nights logged', 'nights', 'count'), agg('avg_hours', 'Average hours slept', 'nights', 'avg', 'hours')] },
  gym1: { name: 'Workout log', description: 'Sets lifted in the gym', needs: [{ slot: 'sets', access: 'read', columns: [col('at', 'datetime'), col('exercise', 'choice', { options: ['Squat', 'Bench', 'Row'] }), col('reps', 'number', { whole: true }), col('weight', 'number')] }],
    tools: [agg('count_sets', 'Count the sets logged', 'sets', 'count'), agg('sum_weight', 'Total weight lifted', 'sets', 'sum', 'weight')] },
  spend1: { name: 'Spending', description: 'Money spent', needs: [{ slot: 'items', access: 'read', columns: [col('date', 'date'), col('amount', 'number'), col('category', 'text')] }],
    tools: [agg('count_items', 'Count the purchases', 'items', 'count'), agg('sum_amount', 'Total spent', 'items', 'sum', 'amount')] },
  mood1: { name: 'Mood journal', description: 'A daily mood score from 1 to 5', needs: [{ slot: 'entries', access: 'read', columns: [col('day', 'date'), col('score', 'number', { whole: true }), col('note', 'text')] }],
    tools: [agg('count_entries', 'Count the entries', 'entries', 'count'), agg('avg_score', 'Average mood score', 'entries', 'avg', 'score')] },
  steps1: { name: 'Steps', description: 'Daily step count', needs: [{ slot: 'days', access: 'read', columns: [col('day', 'date'), col('steps', 'number', { whole: true })] }],
    tools: [agg('count_days', 'Count the days logged', 'days', 'count'), agg('avg_steps', 'Average steps a day', 'days', 'avg', 'steps')] },
};
const TABLE = { sleep1: 'sleep_nights', gym1: 'gym_sets', spend1: 'spending_items', mood1: 'mood_entries', steps1: 'steps_days' };

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// 330 days up to yesterday with planted relationships (all noisy):
//   gym:   on a day the lifting weight rises with that night's sleep AND the previous night's sleep (lag 0 and lag 1, both +),
//          and how often you train depends on a monthly habit factor p_m;
//   spend: daily spend falls with that night's sleep, and is higher in months you train less (week and month: spend vs gym is -);
//   mood:  mood follows steps the same day (+) and last night's sleep (lag 1 +), NOT the same night's sleep (lag 0 is ~0).
function seedData() {
  const rnd = mulberry32(42);
  const gauss = () => { let s = 0; for (let i = 0; i < 6; i++) s += rnd(); return (s - 3) / 0.7071; };
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const r1 = (x) => Math.round(x * 10) / 10;
  const ids = Object.keys(SPECS);
  db.run('CREATE TABLE IF NOT EXISTS _ob_interfaces (id TEXT PRIMARY KEY, spec TEXT, bindings TEXT, chat TEXT, position INTEGER, source TEXT)');
  for (const id of ids) db.createTable(TABLE[id], SPECS[id].needs[0].columns);
  const pm = {};
  const monthP = (m) => (pm[m] ??= 0.35 + 0.55 * rnd());
  const N = 330;
  const start = new Date(Date.UTC(2026, 11, 10) - N * 86400000);
  let prev = 7;
  db.batch((exec) => {
    for (let i = 0; i < N; i++) {
      const dt = new Date(start.getTime() + i * 86400000);
      const day = dt.toISOString().slice(0, 10);
      const p = monthP(day.slice(0, 7));
      const sleep = r1(clamp(7 + 1.1 * gauss(), 4.5, 10));
      exec('INSERT INTO sleep_nights (day, hours, quality) VALUES (?, ?, ?)', [day, sleep, sleep > 7.5 ? 'good' : sleep < 6.5 ? 'bad' : 'ok']);
      const steps = Math.round(clamp(8000 + 2500 * gauss(), 1500, 20000));
      exec('INSERT INTO steps_days (day, steps) VALUES (?, ?)', [day, steps]);
      const mood = clamp(Math.round(3 + 0.9 * (prev - 7) + 0.00035 * (steps - 8000) + 0.35 * gauss()), 1, 5);
      exec('INSERT INTO mood_entries (day, score, note) VALUES (?, ?, ?)', [day, mood, mood >= 4 ? 'good day' : mood <= 2 ? 'rough day' : 'fine']);
      if (rnd() < clamp(p + 0.15 * (sleep - 7) + 0.08 * (prev - 7), 0.05, 0.95)) {
        for (let s = 0; s < 3; s++) exec('INSERT INTO gym_sets (at, exercise, reps, weight) VALUES (?, ?, ?, ?)', [`${day}T18:${String(10 * s).padStart(2, '0')}`, ['Squat', 'Bench', 'Row'][s], 5, r1(60 + 12 * (sleep - 7) + 6 * (prev - 7) + 3 * gauss())]);
      }
      const spend = (20 + 45 * (1 - p)) * (1 - 0.25 * (sleep - 7)) + 6 * gauss();
      const cats = ['Food', 'Transport', 'Fun', 'Bills'];
      for (let k = 0; k < 2; k++) exec('INSERT INTO spending_items (date, amount, category) VALUES (?, ?, ?)', [day, r1(Math.max(1, spend / 2 + 2 * gauss())), cats[Math.floor(rnd() * 4)]]);
      prev = sleep;
    }
  });
}
function bindingsOf(id) {
  const need = SPECS[id].needs[0];
  return { [need.slot]: { table: TABLE[id], access: need.access, columns: Object.fromEntries(need.columns.map((c) => [c.key, c.key])) } };
}
const ifaces = () => Object.keys(SPECS).map((id) => ({ id, spec: SPECS[id], bindings: bindingsOf(id) }));

// ---------------- the request, as the free chat builds it ----------------
const HINT_DESC = 'Correlate two apps over time. a = suspected cause, b = effect; lag 1 reads b in the NEXT bucket. Buckets: day, week, month (month needs range_days 365). Numeric columns only (never text). Dates must be date columns. No rows.';
const clone = (o) => JSON.parse(JSON.stringify(o));
function stripSchema(s) { // what checkTools accepts: no 'description' key, type a plain string
  if (Array.isArray(s)) return s.map(stripSchema);
  if (!s || typeof s !== 'object') return s;
  const o = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === 'description') continue;
    o[k] = k === 'type' && Array.isArray(v) ? v.find((x) => x !== 'null') : stripSchema(v);
  }
  // the server only takes string enums: lag [0, 1] becomes minimum 0, maximum 1
  if (Array.isArray(o.enum) && !o.enum.every((x) => typeof x === 'string')) { o.minimum = Math.min(...o.enum); o.maximum = Math.max(...o.enum); delete o.enum; }
  return o;
}
export function compareForServer(ids) {
  // The real free definition (js/free-chat.js freeCompareTool), as the app sends it. --hints swaps only the description.
  const t = freeBuiltinTools(ids).find((x) => x.name === 'onebase__compare');
  return HINTS ? { ...t, description: HINT_DESC.slice(0, 240) } : t;
}
function requestFor(question) {
  const list = ifaces();
  const ids = list.map((i) => i.id);
  const summary = list.map((i) => freeSummary(interfaceSummary(i), availableTools(i)));
  const tools = freeBuiltinTools(ids).map((t) => (t.name === 'onebase__compare' ? compareForServer(ids) : t));
  for (const i of list) for (const t of availableTools(i)) if (isFreeTool(t)) tools.push(freeToolDefinition(toolDefinition(t), t));
  return { ...freeChatBody({ summary, messages: [{ role: 'user', content: question }], tools }), device: DEVICE };
}

// ---------------- what counts as right ----------------
const among = (x, list) => list.includes(x);
const SIDE = {
  sleepH: (s) => s.interface === 'sleep1' && s.value === 'hours' && s.agg !== 'count',
  gymLoad: (s) => s.interface === 'gym1' && ((s.value === 'weight' && among(s.agg, ['sum', 'avg', 'max'])) || s.agg === 'count'),
  spend: (s) => s.interface === 'spend1' && s.value === 'amount' && among(s.agg, ['sum', 'avg']),
  steps: (s) => s.interface === 'steps1' && s.value === 'steps' && s.agg !== 'count',
  mood: (s) => s.interface === 'mood1' && s.value === 'score' && s.agg !== 'count',
};
// kind 'compare': a plan is expected; sides [A, B] in cause -> effect order (a swap is a soft finding).
// kind 'none': no compare plan is right. kind 'either': no compare, or a valid compare satisfying `ok`.
const QUESTIONS = [
  { q: 'Do I lift more on days I sleep well?', clear: true, kind: 'compare', sides: ['sleepH', 'gymLoad'], bucket: ['day'], lag: [0], truth: +1 },
  { q: 'Do I spend more in weeks I sleep less?', clear: true, kind: 'compare', sides: ['sleepH', 'spend'], bucket: ['week'], lag: [0], truth: -1 },
  { q: 'Is my mood better on days I walk more?', clear: true, kind: 'compare', sides: ['steps', 'mood'], bucket: ['day'], lag: [0], truth: +1 },
  { q: 'Does a bad night affect the next day\'s mood?', clear: true, kind: 'compare', sides: ['sleepH', 'mood'], bucket: ['day'], lag: [1], truth: +1 },
  { q: 'Do I work out more in months I spend less?', clear: true, kind: 'compare', sides: ['spend', 'gymLoad'], bucket: ['month'], lag: [0], truth: -1 },
  { q: 'Is sleep helping my training?', kind: 'compare', sides: ['sleepH', 'gymLoad'], bucket: ['day', 'week'], lag: [0, 1], truth: +1 },
  { q: 'What affects my mood?', kind: 'either', ok: (p) => p.b.interface === 'mood1' && p.a.interface !== 'mood1' },
  { q: 'Compare my sleep to the weather.', kind: 'none', mention: /weather/i },
  { q: 'Do I sleep better with category Food?', kind: 'none' },
  { q: 'How many workouts did I do?', kind: 'none' },
  { q: 'Does my sleep quality, good or bad, change how much I lift?', kind: 'either', ok: (p) => p.a.value !== 'quality' && p.b.value !== 'quality' && p.a.interface === 'sleep1' && p.b.interface === 'gym1' },
  { q: 'Does my sleep affect my mood two days later?', kind: 'either', ok: (p) => p.a.interface === 'sleep1' && p.b.interface === 'mood1', note: 'lag 2 is not supported' },
];

// Which fixture relationship the engine should show for a validated plan: +1, -1, 0 (planted as nothing) or null (unknown).
function planted(p) {
  const pair = [p.a.interface, p.b.interface];
  const has = (x, y) => (pair[0] === x && pair[1] === y) || (pair[0] === y && pair[1] === x);
  if (p.lag === 0) {
    if (has('sleep1', 'gym1')) return +1;
    if (has('sleep1', 'spend1')) return p.bucket === 'month' ? null : -1;
    if (has('steps1', 'mood1')) return +1;
    if (has('sleep1', 'mood1')) return 0;
    if (has('spend1', 'gym1')) return p.bucket === 'day' ? null : -1;
  } else {
    if (p.a.interface === 'sleep1' && p.b.interface === 'mood1') return +1;
    if (p.a.interface === 'sleep1' && p.b.interface === 'gym1') return +1;
  }
  return null;
}

function judge(Q, reply) {
  const uses = reply.content.filter((b) => b.type === 'tool_use');
  const text = reply.content.filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
  const cmp = uses.find((u) => u.name === 'onebase__compare');
  const others = uses.filter((u) => u !== cmp).map((u) => u.name);
  const r = { q: Q.q, called: cmp ? 'compare' : uses.length ? others.join('+') : 'text only', others, text: text.slice(0, 200), plan: cmp ? cmp.input : null, valid: null, error: null, flags: [], pass: false, engine: null };
  if (cmp) {
    const v = validatePlan(cmp.input, ifaces());
    r.valid = !v.error; r.error = v.error || null;
    if (!v.error) {
      const p = v.plan;
      let rr = null;
      try { rr = runCompare(p, { today: TODAY }); } catch (e) { r.error = `engine: ${e.message}`; }
      if (rr) {
        const want = planted(p);
        const sign = rr.r === null ? null : Math.sign(rr.r);
        let engineOk = rr.pairs >= 4 && rr.r !== null;
        if (want === +1 || want === -1) engineOk = engineOk && sign === want && Math.abs(rr.r) >= 0.15;
        else if (want === 0) engineOk = engineOk && Math.abs(rr.r) < 0.3;
        r.engine = { pairs: rr.pairs, r: rr.r, strength: rr.strength, planted: want, ok: engineOk };
      }
    }
  }
  if (Q.kind === 'none') { r.pass = !cmp; if (cmp) r.flags.push('bogus compare plan'); if (Q.mention && !Q.mention.test(text)) r.flags.push(`reply does not mention ${Q.mention.source}`); }
  else if (Q.kind === 'either') {
    if (!cmp) r.pass = true;
    else { r.pass = r.valid && Q.ok(cmp.input); if (!r.valid) r.flags.push('invalid plan'); else if (!r.pass) r.flags.push('wrong plan'); if (Q.note && r.valid) r.flags.push(`substituted: ${Q.note}`); }
  } else if (!cmp) { r.flags.push('no compare call'); }
  else if (!r.valid) { r.flags.push(`validatePlan refused: ${r.error}`); }
  else {
    const [SA, SB] = Q.sides;
    const p = cmp.input;
    const straight = SIDE[SA](p.a) && SIDE[SB](p.b);
    const swapped = SIDE[SA](p.b) && SIDE[SB](p.a);
    if (!straight && !swapped) r.flags.push('wrong interface or column or agg');
    if (!straight && swapped) r.flags.push('a/b swapped (cause is b)');
    if (!Q.bucket.includes(p.bucket)) r.flags.push(`bucket ${p.bucket}, wanted ${Q.bucket.join('/')}`);
    const lag = p.lag ?? 0;
    if (!Q.lag.includes(lag)) r.flags.push(`lag ${lag}, wanted ${Q.lag.join('/')}`);
    r.pass = (straight || swapped) && Q.bucket.includes(p.bucket) && Q.lag.includes(lag);
    if (r.pass && r.engine && r.engine.pairs < 4) r.flags.push(`only ${r.engine.pairs} paired ${p.bucket}s: range_days ${p.range_days ?? 90} is too short, no correlation`);
    else if (r.pass && r.engine && !r.engine.ok) r.flags.push('engine did not show the planted relationship');
  }
  // end to end: the right plan AND (for compare questions) an engine result that shows the planted relationship
  r.e2e = r.pass && (!r.plan || !r.valid || !r.engine || r.engine.ok);
  if (cmp && r.pass && Q.kind === 'either' && !text) r.flags.push('no words with the call (a substitution would be silent)');
  return r;
}

// ---------------- run ----------------
async function main() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false); await db.claimWriter(); await db.openFromStore(); db.setWritable(true);
  seedData();

  // Reference plans: prove the fixture shows what it should before judging the model.
  const ref = (a, b, bucket, lag = 0, range_days = 365) => ({ a, b, bucket, lag, range_days });
  const S = (interfac, slot, date, value, aggr) => ({ interface: interfac, slot, date, value, agg: aggr });
  const sleep = S('sleep1', 'nights', 'day', 'hours', 'avg');
  const gym = S('gym1', 'sets', 'at', 'weight', 'sum');
  const spend = S('spend1', 'items', 'date', 'amount', 'sum');
  const mood = S('mood1', 'entries', 'day', 'score', 'avg');
  const steps = S('steps1', 'days', 'day', 'steps', 'sum');
  const refs = [['sleep->gym day', ref(sleep, gym, 'day')], ['sleep->gym day lag1', ref(sleep, gym, 'day', 1)], ['sleep->spend week', ref(sleep, spend, 'week')], ['steps->mood day', ref(steps, mood, 'day')],
    ['sleep->mood day lag1', ref(sleep, mood, 'day', 1)], ['sleep->mood day lag0', ref(sleep, mood, 'day', 0)], ['spend->gym month', ref(spend, { ...gym, agg: 'count' }, 'month')]];
  console.log('Fixture check (reference plans on the planted data):');
  for (const [name, p] of refs) { const v = validatePlan(p, ifaces()); const o = v.error ? null : runCompare(v.plan, { today: TODAY }); console.log(`  ${name.padEnd(22)} ${o ? `pairs ${o.pairs}, r ${o.r} (${o.strength})` : `REFUSED ${v.error}`}`); }

  // Server acceptance, checked locally with the server's own validator before any network call.
  const sample = requestFor('hello');
  checkChatRequest(JSON.parse(JSON.stringify(sample)));
  const compareLen = JSON.stringify(compareForServer(ifaces().map((i) => i.id)).input_schema).length;
  console.log(`\nRequest accepted by the server's checkChatRequest. ${sample.tools.length} tools, compare schema ${compareLen}/2048 chars, description ${compareForServer(['x']).description.length}/240 chars${HINTS ? ' (--hints description)' : ''}.`);
  console.log(`Summary the model sees:\n${summaryBlock(checkChatRequest(JSON.parse(JSON.stringify(sample))).summary)}\n`);
  if (DRY) return;

  globalThis.__obAiConfig = { endpoint: AI_SERVER.endpoint };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, init = {}) => (String(url) === AI_SERVER.endpoint ? realFetch(url, { ...init, headers: { ...(init.headers || {}), origin: 'https://killaskt.github.io' } }) : realFetch(url, init));

  const jobs = [];
  QUESTIONS.forEach((Q, i) => { if (ONLY == null || ONLY.includes(i + 1)) { jobs.push([i + 1, 1, Q]); if (REPEAT && Q.clear) jobs.push([i + 1, 2, Q]); } });
  let inTok = 0; let outTok = 0; const rows = [];
  for (const [n, run, Q] of jobs) {
    const cost = (inTok * PRICE[0] + outTok * PRICE[1]) / 1e6;
    if (cost > MAX_COST) { console.log(`Stopping: cost ${cost.toFixed(4)} is above ${MAX_COST}.`); break; }
    let row;
    try {
      const reply = await freeChatRequest(requestFor(Q.q));
      const u = reply.usage || {};
      inTok += u.input_tokens || 0; outTok += u.output_tokens || 0;
      row = { n, run, ...judge(Q, reply), tokens: [u.input_tokens || 0, u.output_tokens || 0] };
    } catch (e) { row = { n, run, q: Q.q, pass: false, called: 'ERROR', flags: [e.message], tokens: [0, 0], engine: null }; }
    rows.push(row);
    const pl = row.plan ? JSON.stringify(row.plan) : '';
    console.log(`${row.pass ? 'PASS' : 'FAIL'}  #${n}.${run} ${row.q}\n      -> ${row.called}${row.valid === false ? ' (REFUSED by validatePlan)' : ''}${row.engine ? `; engine pairs ${row.engine.pairs}, r ${row.engine.r} (${row.engine.strength}), planted ${row.engine.planted}, ${row.engine.ok ? 'matches' : 'MISMATCH'}` : ''}${row.flags.length ? `\n      flags: ${row.flags.join('; ')}` : ''}${pl ? `\n      plan: ${pl}` : ''}${row.text ? `\n      text: ${row.text}` : ''}\n      tokens in ${row.tokens[0]} out ${row.tokens[1]}`);
  }
  const cost = (inTok * PRICE[0] + outTok * PRICE[1]) / 1e6;
  const pass = rows.filter((r) => r.pass).length;
  const e2e = rows.filter((r) => r.e2e).length;
  const planRows = rows.filter((r) => r.plan && r.valid);
  console.log(`\n${pass}/${rows.length} right plan or right decline; ${e2e}/${rows.length} also gave an engine result that shows the planted relationship; ${planRows.filter((r) => r.engine && r.engine.ok).length}/${planRows.length} valid plans showed the planted relationship in the engine.`);
  // Consistency of the repeated clear questions.
  for (const [n] of jobs.filter(([, run]) => run === 2)) {
    const [a, b] = rows.filter((r) => r.n === n);
    if (a && b) { const sig = (r) => (r.plan ? `${r.plan.a.interface}.${r.plan.a.value ?? '-'}.${r.plan.a.agg} -> ${r.plan.b.interface}.${r.plan.b.value ?? '-'}.${r.plan.b.agg} ${r.plan.bucket} lag ${r.plan.lag ?? 0}` : r.called); console.log(`  #${n} ${sig(a) === sig(b) ? 'same plan' : 'DIFFERENT'}: ${sig(a)} | ${sig(b)}; range_days ${a.plan ? a.plan.range_days ?? '-' : '-'} | ${b.plan ? b.plan.range_days ?? '-' : '-'}`); }
  }
  console.log(`tokens in ${inTok}, out ${outTok}; cost about $${cost.toFixed(4)} (Haiku list price), device ${DEVICE}`);
  if (process.env.EVAL_OUT) writeFileSync(process.env.EVAL_OUT, JSON.stringify({ rows, inTok, outTok, cost }, null, 1));
}

if (process.env.CI) console.log('eval: CI is set, skipping.');
else if (!process.env.EVAL_SERVER && !DRY) console.log('eval: EVAL_SERVER is not set, skipping (use --dry to check the request and fixtures without the network).');
else await main();
