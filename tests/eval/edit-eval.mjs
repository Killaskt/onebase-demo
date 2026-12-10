// Opt-in eval: can a cheaper model (Haiku) do free-tier EDITS as well as Sonnet? Never in CI.
//   EVAL_SERVER=1 node --import ./tests/setup.mjs tests/eval/edit-eval.mjs bases            build each base app once (Sonnet)
//   EVAL_SERVER=1 node --import ./tests/setup.mjs tests/eval/edit-eval.mjs run --model haiku --runs 1 [--only id,id]
//   node --import ./tests/setup.mjs tests/eval/edit-eval.mjs report                         scorecard + fallback-policy simulation
// Goes through the free server only (no key). Each model group uses its own clearly named device id (eval-edit-...)
// so the per-device caps are not shared with real users. Results are appended to tests/eval/out/edit-eval/results.jsonl
// (git-ignored); a running cost total is kept in ledger.json and the run stops before EVAL_BUDGET (default $0.80).
import { mkdirSync, writeFileSync, readFileSync, appendFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { askModel } from '../../js/agent.js';
import { validateSpec, screensOf } from '../../js/spec.js';
import { lintSpec } from '../../js/lint.js';
import { diffSpecs } from '../../js/specdiff.js';
import { BASES, EDITS } from './edit-prompts.mjs';
import { installServerFetch, costOf, MODELS } from './server-lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = process.env.EVAL_OUT || path.join(here, 'out', 'edit-eval');
const BUDGET = Number(process.env.EVAL_BUDGET || 0.8);
const STAMP = process.env.EVAL_STAMP || 'r1';
const f = (n) => path.join(OUT, n);
const readJson = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---------- scoring ----------

// Every (slot, column) a block reads or writes, collected from the spec's JSON: "col" keys anywhere (form fields, stats items,
// sort, filter, where), x/y/by of charts, the cols of lists and cards, and "reorder". The slot is the nearest enclosing "slot".
export function refsOf(spec) {
  const refs = new Set();
  const walk = (n, slot) => {
    if (Array.isArray(n)) { n.forEach((x) => walk(x, slot)); return; }
    if (!n || typeof n !== 'object') return;
    const s = typeof n.slot === 'string' ? n.slot : slot;
    if (s) {
      for (const k of ['col', 'x', 'y', 'by', 'reorder']) if (typeof n[k] === 'string') refs.add(`${s}.${n[k]}`);
      if (n.cols && typeof n.cols === 'object') for (const v of Object.values(n.cols)) if (typeof v === 'string') refs.add(`${s}.${v}`);
    }
    for (const v of Object.values(n)) walk(v, s);
  };
  for (const s of screensOf(spec)) walk(s.blocks, null);
  return refs;
}

// What an edit lost that nobody asked to lose. `allow` = { cols: ['slot.key'], slots: [], screens: [] } names the removals the
// prompt requested (e.g. renaming a field drops the old key). Returns a list of short strings; empty = nothing lost.
export function destructive(base, after, allow = {}) {
  const lost = [];
  const okCol = new Set(allow.cols || []);
  const okSlot = new Set(allow.slots || []);
  const okScreen = new Set(allow.screens || []);
  for (const n of base.needs || []) {
    const m = (after.needs || []).find((x) => x.slot === n.slot);
    if (!m) { if (!okSlot.has(n.slot)) lost.push(`table binding ${n.slot}`); continue; }
    for (const c of n.columns || []) if (!(m.columns || []).some((x) => x.key === c.key) && !okCol.has(`${n.slot}.${c.key}`)) lost.push(`column ${n.slot}.${c.key}`);
    const rank = { read: 0, write: 1, delete: 2 };
    if ((rank[m.access] ?? -1) < (rank[n.access] ?? -1) && !allow.access) lost.push(`access ${n.slot} ${n.access}->${m.access}`);
  }
  const was = new Set(screensOf(after).map((s) => s.id));
  for (const s of screensOf(base)) if (!was.has(s.id) && !okScreen.has(s.id)) lost.push(`screen ${s.id}`);
  const now = refsOf(after);
  for (const r of refsOf(base)) if (!now.has(r) && !okCol.has(r) && !lost.some((l) => l.endsWith(r.split('.')[0] + '.' + r.split('.')[1]))) lost.push(`binding ${r} no longer used`);
  return lost;
}

const lookOf = (s) => JSON.stringify(s.look || null) + (s.color || '') + (s.icon || '');
export const lintNew = (base, spec) => { const b = new Set(lintSpec(base, { shapes: [] })); return lintSpec(spec, { shapes: [] }).filter((m) => !b.has(m)); };

export function score(base, edit, out, usage, modelKey) {
  const spec = out.spec;
  const row = { id: edit.id, base: edit.base, model: modelKey, run: edit.run, prompt: edit.prompt, ...usage, valid: false, lint: 0, lintNew: [], destructive: [], lookKept: null, done: false, diff: [], note: '' };
  if (!spec) { row.note = (out.errors && out.errors[0]) || out.reply.slice(0, 100); return row; }
  const errs = validateSpec(spec);
  row.valid = errs.length === 0;
  if (!row.valid) { row.note = errs[0]; return row; }
  row.lint = lintSpec(spec, { shapes: [] }).length;
  row.lintNew = lintNew(base, spec);
  row.destructive = destructive(base, spec, edit.allow);
  row.lookKept = edit.look ? true : lookOf(base) === lookOf(spec);
  try { row.done = !!edit.check(spec, base); } catch (e) { row.note = `check error: ${e.message}`; }
  row.diff = diffSpecs(base, spec);
  return row;
}
// A Haiku result Sonnet would not have to redo.
export const acceptable = (r) => r.valid && r.lintNew.length === 0 && r.destructive.length === 0;

// ---------- running ----------

const ledgerPath = f('ledger.json');
const ledger = () => readJson(ledgerPath, { spent: 0 });
const addSpend = (c) => { const l = ledger(); l.spent = +(l.spent + c).toFixed(5); writeFileSync(ledgerPath, JSON.stringify(l)); return l.spent; };

async function main() {
  const [cmd = 'report'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
  mkdirSync(OUT, { recursive: true });
  if (cmd === 'report') return report();
  if (process.env.CI) return console.log('edit-eval: CI is set, skipping.');
  if (!process.env.EVAL_SERVER) return console.log('edit-eval: set EVAL_SERVER=1 (it goes through the free server; no key is used).');
  let dev = '';
  const net = installServerFetch({ device: () => dev });
  const guard = () => { if (ledger().spent >= BUDGET) throw new Error(`budget $${BUDGET} reached ($${ledger().spent})`); };

  if (cmd === 'bases') {
    for (const b of BASES) {
      if (existsSync(f(`base-${b.slug}.json`)) && !process.argv.includes('--force')) { console.log(`base ${b.slug}: exists`); continue; }
      guard();
      dev = `eval-edit-${STAMP}-base-${b.slug}`;
      net.setModel('sonnet');
      const out = await askModel({ chat: [{ role: 'user', text: b.prompt }], schema: [] });
      const usage = await net.take();
      const total = addSpend(usage.cost);
      const errs = out.spec ? validateSpec(out.spec) : ['no spec'];
      console.log(`base ${b.slug}: ${out.spec ? 'ok' : 'FAILED'} valid=${!errs.length} screens=${out.spec ? screensOf(out.spec).length : 0} in=${usage.input} out=${usage.output} cost=$${usage.cost.toFixed(4)} total=$${total.toFixed(4)}`);
      if (out.spec) writeFileSync(f(`base-${b.slug}.json`), JSON.stringify({ prompt: b.prompt, usage, spec: out.spec }, null, 2));
    }
    return;
  }
  if (cmd === 'run') {
    const modelKey = arg('model') || process.env.EVAL_MODEL;
    if (!MODELS[modelKey]) throw new Error('--model haiku|sonnet is required');
    const runs = Number(arg('runs') || 1);
    const first = Number(arg('first') || 1);
    const only = (arg('only') || '').split(',').filter(Boolean);
    const sonnetEst = 0.045; // stop before a call that could pass the budget
    for (let run = first; run < first + runs; run++) {
      for (const e of EDITS) {
        if (only.length && !only.includes(e.id)) continue;
        const done = readFileSync(f('results.jsonl'), { flag: 'a+', encoding: 'utf8' }).split('\n').filter(Boolean).map((l) => JSON.parse(l));
        if (done.some((r) => r.id === e.id && r.model === modelKey && r.run === run)) continue;
        const spent = ledger().spent;
        if (spent + (modelKey === 'sonnet' ? sonnetEst : 0.01) > BUDGET) { console.log(`stopping: $${spent.toFixed(3)} spent, next call could pass $${BUDGET}`); return; }
        const baseFile = readJson(f(`base-${e.base}.json`), null);
        if (!baseFile) throw new Error(`no base ${e.base}; run "bases" first`);
        const base = baseFile.spec;
        dev = `eval-edit-${STAMP}-${modelKey}-${e.base}-r${run}`;
        net.setModel(modelKey);
        let out; let usage;
        try { out = await askModel({ chat: [{ role: 'user', text: e.prompt }], schema: [], currentSpec: clone(base) }); } catch (err) { out = { spec: null, reply: `error: ${err.message}`, errors: [err.message] }; }
        usage = await net.take();
        const total = addSpend(usage.cost);
        const row = score(base, { ...e, run }, out, usage, modelKey);
        appendFileSync(f('results.jsonl'), JSON.stringify(row) + '\n');
        if (out.spec) writeFileSync(f(`spec-${e.id}-${modelKey}-r${run}.json`), JSON.stringify(out.spec, null, 2));
        console.log(`${e.id.padEnd(16)} ${modelKey.padEnd(6)} r${run} valid=${row.valid} lintNew=${row.lintNew.length} destructive=${row.destructive.length} done=${row.done} calls=${usage.calls} in=${usage.input} out=${usage.output} $${usage.cost.toFixed(4)} | total $${total.toFixed(3)}${row.note ? ' | ' + row.note : ''}`);
      }
    }
    return;
  }
  throw new Error(`unknown command ${cmd}`);
}

function report() {
  const rows = existsSync(f('results.jsonl')) ? readFileSync(f('results.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const yn = (b) => (b ? 'yes' : 'NO');
  console.log('id               model  run valid lint(new) destructive                       look done  calls   in    out   cost');
  for (const r of rows) console.log(`${r.id.padEnd(16)} ${r.model.padEnd(6)} r${r.run}  ${yn(r.valid).padEnd(5)} ${String(r.lintNew.length).padEnd(9)} ${(r.destructive.join('; ') || '-').slice(0, 34).padEnd(34)} ${yn(r.lookKept).padEnd(4)} ${yn(r.done).padEnd(4)}  ${String(r.calls).padEnd(5)} ${String(r.input).padEnd(5)} ${String(r.output).padEnd(5)} $${r.cost.toFixed(4)}`);
  const by = (k) => rows.filter((r) => r.model === k);
  const sum = (a, g) => a.reduce((n, r) => n + g(r), 0);
  console.log('\nper model');
  for (const k of Object.keys(MODELS)) {
    const a = by(k); if (!a.length) continue;
    console.log(`${k}: n=${a.length} valid=${a.filter((r) => r.valid).length} lintClean=${a.filter((r) => r.lintNew.length === 0 && r.valid).length} destructive=${a.filter((r) => r.destructive.length).length} lookLost=${a.filter((r) => r.lookKept === false).length} done=${a.filter((r) => r.done).length} acceptable=${a.filter(acceptable).length} repaired=${a.filter((r) => r.calls > 1).length} cost=$${sum(a, (r) => r.cost).toFixed(4)} avg=$${(sum(a, (r) => r.cost) / a.length).toFixed(4)}`);
  }
  // Policy: Haiku first; when its result is invalid, has new lint problems or lost something, run Sonnet instead (its recorded run).
  const hs = by('haiku'); const ss = by('sonnet');
  let n = 0; let ok = 0; let cost = 0; let sonnetCost = 0; let fell = 0; let okNoFb = 0; let costNoFb = 0;
  for (const h of hs) {
    const s = ss.find((x) => x.id === h.id);
    if (!s) continue;
    n++; sonnetCost += s.cost;
    const good = acceptable(h) && h.done;
    cost += h.cost; costNoFb += h.cost;
    if (acceptable(h)) { if (h.done) ok++; } else { fell++; cost += s.cost; if (s.done && acceptable(s)) ok++; }
    if (good) okNoFb++;
  }
  if (n) console.log(`\nfallback policy over ${n} haiku runs paired with a sonnet run: fell back ${fell}; fully successful (valid, clean, nothing lost, request done) ${ok}/${n}; expected cost/edit $${(cost / n).toFixed(4)} vs sonnet-only $${(sonnetCost / n).toFixed(4)}; haiku-only success ${okNoFb}/${n} at $${(costNoFb / n).toFixed(4)}`);
  console.log(`spent so far (ledger): $${ledger().spent}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
