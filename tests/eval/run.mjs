// Opt-in evaluation: generate each vague prompt with the real model, validate and lint it,
// save the spec and print a scorecard. Costs a few cents per prompt.
//   ANTHROPIC_API_KEY=sk-ant-... npm run eval
//   EVAL_SERVER=1 node --import ./tests/setup.mjs tests/eval/run.mjs --subset   (through the free server; no local key; add EVAL_MODEL=haiku to try Haiku)
// Skipped without a key or EVAL_SERVER, and never runs when CI is set.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setKey, askModel } from '../../js/agent.js';
import { validateSpec, screensOf, allBlocks } from '../../js/spec.js';
import { lintSpec, shapesOf } from '../../js/lint.js';
import { PROMPTS, SUBSET } from './prompts.mjs';
import { installServerFetch } from './server-lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function runEval({ prompts = PROMPTS, outDir = path.join(here, 'out'), log = console.log } = {}) {
  mkdirSync(outDir, { recursive: true });
  const rows = [];
  const specs = {};
  for (const { slug, prompt, edit, base, schema } of prompts) {
    const row = { slug, prompt, screens: 0, flow: false, ref: false, lint: 0, valid: false, tabs: false, filter: false, range: false, edit: false, gaps: 0, note: '' };
    try {
      // An edit prompt changes the spec built by its base prompt.
      let currentSpec = edit ? specs[base] : undefined;
      if (edit && !currentSpec) { try { currentSpec = JSON.parse(readFileSync(path.join(outDir, `${base}.json`), 'utf8')).spec; } catch { /* none saved */ } }
      if (edit && !currentSpec) throw new Error(`no spec from ${base} to edit`);
      // A prompt may carry the person's existing tables (prompts.mjs `schema`, my-day); the rest start from an empty database.
      const out = await askModel({ chat: [{ role: 'user', text: prompt }], schema: Array.isArray(schema) ? schema : [], ...(currentSpec ? { currentSpec } : {}) });
      if (out.spec) specs[slug] = out.spec;
      row.gaps = (out.gaps || []).length;
      if (!out.spec) {
        row.note = out.reply.slice(0, 80);
        writeFileSync(path.join(outDir, `${slug}.json`), JSON.stringify({ prompt, failed: true, reply: out.reply, errors: out.errors || [], gaps: out.gaps || [], failedSpec: out.failedSpec || null }, null, 2));
      }
      else {
        const spec = out.spec;
        const errs = validateSpec(spec);
        const shapes = edit ? [] : shapesOf(out.brief);
        row.shape = shapes ? shapes.join('+') : '?';
        const lint = lintSpec(spec, { shapes });
        row.valid = errs.length === 0;
        row.screens = screensOf(spec).length;
        row.flow = spec.needs.some((n) => n.flow);
        row.ref = spec.needs.some((n) => n.columns.some((c) => c.kind === 'ref'));
        row.lint = lint.length;
        const blocks = allBlocks(spec).map((x) => x.block);
        row.tabs = Array.isArray(spec.tabs) && spec.tabs.length > 0;
        row.filter = blocks.some((b) => b.type === 'filter');
        row.range = blocks.some((b) => b.range || (b.where && b.where.length));
        row.edit = blocks.some((b) => b.type === 'list' && b.edit);
        row.blocks = allBlocks(spec).length;
        row.note = errs[0] || lint[0] || '';
        writeFileSync(path.join(outDir, `${slug}.json`), JSON.stringify({ prompt, reply: out.reply, brief: out.brief || null, errors: errs, lint, gaps: out.gaps || [], uses: { tabs: row.tabs, filter: row.filter, range: row.range, edit: row.edit }, spec }, null, 2));
      }
    } catch (e) {
      row.note = `error: ${e.message}`.slice(0, 80);
    }
    rows.push(row);
  }
  const yn = (b) => (b ? 'yes' : 'no');
  log(`${'prompt'.padEnd(28)} ${'shape'.padEnd(18)} screens  flow  ref  tabs  filter  range  edit  gaps  lint  valid  note`);
  for (const r of rows) log(`${r.prompt.slice(0, 28).padEnd(28)} ${String(r.shape || '').padEnd(18)} ${String(r.screens).padStart(7)}  ${yn(r.flow).padEnd(4)}  ${yn(r.ref).padEnd(3)}  ${yn(r.tabs).padEnd(4)}  ${yn(r.filter).padEnd(6)}  ${yn(r.range).padEnd(5)}  ${yn(r.edit).padEnd(4)}  ${String(r.gaps).padStart(4)}  ${String(r.lint).padStart(4)}  ${yn(r.valid).padEnd(5)}  ${r.note}`);
  const ok = rows.filter((r) => r.valid).length;
  log(`\n${ok}/${rows.length} valid, ${rows.filter((r) => r.valid && r.lint === 0).length} lint-clean; tabs in ${rows.filter((r) => r.tabs).length}, filter in ${rows.filter((r) => r.filter).length}, range in ${rows.filter((r) => r.range).length}, edit in ${rows.filter((r) => r.edit).length}, ${rows.reduce((n, r) => n + r.gaps, 0)} gaps reported. Specs saved in ${outDir}`);
  return rows;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.env.CI) console.log('eval: CI is set, skipping.');
  else if (process.env.EVAL_SERVER) {
    // Through the free server, as the app would call it: no local key, the app's origin header.
    // EVAL_MODEL=haiku|sonnet (or --model haiku) overrides the model; without it the agent's own choice (Sonnet) is used.
    const mi = process.argv.indexOf('--model');
    installServerFetch({ model: process.env.EVAL_MODEL || (mi > 0 ? process.argv[mi + 1] : undefined) });
    const only = process.env.EVAL_ONLY;
    const list = process.argv.includes('--subset') ? SUBSET : PROMPTS;
    await runEval({ prompts: only ? list.filter((p) => p.slug === only) : list });
  } else if (!process.env.ANTHROPIC_API_KEY) console.log('eval: ANTHROPIC_API_KEY is not set, skipping.');
  else {
    setKey(process.env.ANTHROPIC_API_KEY);
    await runEval(process.argv.includes('--subset') ? { prompts: SUBSET } : {});
  }
}
