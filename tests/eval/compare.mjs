// Compares scored runs side by side: per-requirement pass rates and valid counts for 2 or more runs. No model, no browser.
// Each argument is a run (a folder or file written by tests/eval/score.mjs), as `name=path` or just `path`; commas join
// repeated runs of one group, and bare paths that differ only by a trailing run1, run2 (or -run1) are grouped too, so
// the spread between repeats is shown and a change smaller than it can be read as no result. `--by-model` names a group
// by the model saved with the run (score.mjs --model haiku|sonnet|opus).
//   node --import ./tests/setup.mjs tests/eval/compare.mjs baseline=docs/toolkit-v2/baseline-reqs.json after=docs/toolkit-v2/after-reqs.json
//   node --import ./tests/setup.mjs tests/eval/compare.mjs out/haiku-run1 out/haiku-run2 out/sonnet-run1 out/sonnet-run2
//   node --import ./tests/setup.mjs tests/eval/compare.mjs --by-model out/a out/b out/c  [--out docs/compare.md] [--title "Haiku vs Sonnet"]
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNumbers, renderComparison } from './reqs-lib.mjs';

// "out/haiku/run2" -> "haiku"; "out/sonnet-run1" -> "out/sonnet"'s basename "sonnet"; "baseline-specs" stays.
export function groupName(p) {
  const clean = String(p).replace(/[\\/]+$/, '');
  const base = path.basename(clean).replace(/\.json$/, '');
  if (/^run[-_]?\d+$/i.test(base)) return path.basename(path.dirname(clean)) || base;
  return base.replace(/[-_.]?run[-_]?\d+$/i, '') || base;
}

// argv (without flags) -> [{ name, paths }]. `name=a,b` is explicit; a bare path is named by groupName and joins any
// earlier group of that name.
export function groupArgs(items) {
  const groups = [];
  const add = (name, paths) => {
    const g = groups.find((x) => x.name === name);
    if (g) g.paths.push(...paths); else groups.push({ name, paths: [...paths] });
  };
  for (const it of items) {
    const m = /^([A-Za-z0-9_.-]+)=(.+)$/.exec(it);
    if (m) add(m[1], m[2].split(',').filter(Boolean));
    else for (const p of it.split(',').filter(Boolean)) add(groupName(p), [p]);
  }
  return groups;
}

// The saved run at a path: a file, or the newest reqs-*.json (else score-*.json) in a folder.
export function findRunFile(p) {
  if (!existsSync(p)) throw new Error(`no run at ${p}`);
  if (statSync(p).isFile()) return p;
  const files = readdirSync(p);
  const pick = (prefix) => files.filter((f) => f.startsWith(prefix) && f.endsWith('.json')).map((f) => path.join(p, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  const found = [...pick('reqs-'), ...pick('score-')];
  if (!found.length) throw new Error(`${p} has no reqs-*.json or score-*.json; run tests/eval/score.mjs on it first`);
  return found[0];
}

export function loadRun(p) {
  const file = findRunFile(p);
  const json = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(json.rows) || !json.rows.some((r) => r && 'reqs' in r)) throw new Error(`${file} has no requirement results; run tests/eval/score.mjs again (it predates requirement scoring)`);
  return { file, model: json.model || null, label: json.label || null, numbers: runNumbers(json.rows) };
}

// groups: [{ name, paths }] -> [{ name, runs: [numbers] }] (with --by-model, regrouped by each run's saved model).
export function loadGroups(groups, { byModel = false } = {}) {
  const out = [];
  for (const g of groups) {
    for (const p of g.paths) {
      const run = loadRun(p);
      const name = byModel && run.model ? run.model : g.name;
      const hit = out.find((x) => x.name === name);
      if (hit) hit.runs.push(run.numbers); else out.push({ name, runs: [run.numbers] });
    }
  }
  return out;
}

export function parseCompareArgs(argv) {
  const opts = { items: [], byModel: false, out: null, title: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--by-model') opts.byModel = true;
    else if ((a === '--out' || a === '--title') && i + 1 < argv.length) opts[a.slice(2)] = argv[++i];
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else opts.items.push(a);
  }
  return opts;
}

export function compare(argv, log = console.log) {
  const opts = parseCompareArgs(argv);
  const groups = loadGroups(groupArgs(opts.items), { byModel: opts.byModel });
  if (groups.length < 2) throw new Error('give 2 or more runs to compare (name=folder, folder, or --by-model with several folders)');
  const md = renderComparison(groups, opts.title ? { title: opts.title } : {});
  if (opts.out) writeFileSync(path.resolve(opts.out), md);
  log(md);
  return md;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { compare(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
