// Opt-in evaluation: generate each vague prompt with the real model, validate and lint it,
// save the spec and print a scorecard. Costs a few cents per prompt.
//   ANTHROPIC_API_KEY=sk-ant-... npm run eval
// Skipped without a key, and never runs when CI is set.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setKey, askModel } from '../../js/agent.js';
import { validateSpec, screensOf, allBlocks } from '../../js/spec.js';
import { lintSpec } from '../../js/lint.js';
import { PROMPTS } from './prompts.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function runEval({ prompts = PROMPTS, outDir = path.join(here, 'out'), log = console.log } = {}) {
  mkdirSync(outDir, { recursive: true });
  const rows = [];
  for (const { slug, prompt } of prompts) {
    const row = { slug, prompt, screens: 0, flow: false, ref: false, lint: 0, valid: false, tabs: false, filter: false, range: false, edit: false, gaps: 0, note: '' };
    try {
      const out = await askModel({ chat: [{ role: 'user', text: prompt }], schema: [] });
      row.gaps = (out.gaps || []).length;
      if (!out.spec) row.note = out.reply.slice(0, 80);
      else {
        const spec = out.spec;
        const errs = validateSpec(spec);
        const lint = lintSpec(spec);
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
  log(`${'prompt'.padEnd(28)} screens  flow  ref  tabs  filter  range  edit  gaps  lint  valid  note`);
  for (const r of rows) log(`${r.prompt.slice(0, 28).padEnd(28)} ${String(r.screens).padStart(7)}  ${yn(r.flow).padEnd(4)}  ${yn(r.ref).padEnd(3)}  ${yn(r.tabs).padEnd(4)}  ${yn(r.filter).padEnd(6)}  ${yn(r.range).padEnd(5)}  ${yn(r.edit).padEnd(4)}  ${String(r.gaps).padStart(4)}  ${String(r.lint).padStart(4)}  ${yn(r.valid).padEnd(5)}  ${r.note}`);
  const ok = rows.filter((r) => r.valid).length;
  log(`\n${ok}/${rows.length} valid, ${rows.filter((r) => r.valid && r.lint === 0).length} lint-clean; tabs in ${rows.filter((r) => r.tabs).length}, filter in ${rows.filter((r) => r.filter).length}, range in ${rows.filter((r) => r.range).length}, edit in ${rows.filter((r) => r.edit).length}, ${rows.reduce((n, r) => n + r.gaps, 0)} gaps reported. Specs saved in ${outDir}`);
  return rows;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.env.CI) console.log('eval: CI is set, skipping.');
  else if (!process.env.ANTHROPIC_API_KEY) console.log('eval: ANTHROPIC_API_KEY is not set, skipping.');
  else {
    setKey(process.env.ANTHROPIC_API_KEY);
    await runEval();
  }
}
