// Scores an evaluation run: reads the JSON files tests/eval/run.mjs wrote (one per prompt), prints a scorecard and the
// distinctness summary, scores every valid app against the 12 requirements (docs/build-instructions.md) and writes
// <out>/score-<label>.json and .md plus <out>/reqs-<label>.md and .json (the numbers tests/eval/compare.mjs reads). Without --shots only the checks that read the spec run;
// with --shots each app is also installed with realistic rows, shot at 390 px on every screen (and with no rows) and
// measured, which scores requirements 2, 4, 6, 8 and 12 too and saves contact sheets. No model calls, no network beyond
// 127.0.0.1.
//   node --import ./tests/setup.mjs tests/eval/score.mjs [--dir tests/eval/out] [--prompts north|legacy|subset] [--shots]
//        [--label baseline] [--out <folder>] [--seed realistic|sample] [--today 2026-12-11] [--model haiku] [--reqs-md <file>]
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROMPTS, LEGACY, SUBSET } from './prompts.mjs';
import { scoreRun, formatTable, renderMarkdown, parseArgs } from './score-lib.mjs';
import { scoreApp, renderReqsMarkdown, summarizeReqs, REQUIREMENTS, pct } from './reqs-lib.mjs';
import { TODAY } from './seeds.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PROMPT_SETS = { north: PROMPTS, legacy: LEGACY, subset: SUBSET };

// [{ slug, data }] for every run output in dir (score files and anything unreadable are skipped).
export function readRun(dir) {
  return readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('score-')).sort().flatMap((f) => {
    try { return [{ slug: f.slice(0, -5), data: JSON.parse(readFileSync(path.join(dir, f), 'utf8')) }]; }
    catch (e) { console.log(`skip ${f}: ${e.message}`); return []; }
  });
}

// Adds `reqs` to every row of a scored run: valid apps get the 12 requirement results, others none.
export function addReqs(result, bySlug, shotsBySlug = {}) {
  for (const r of result.rows) {
    if (!r.valid) { r.reqs = null; continue; }
    const data = bySlug.get(r.slug);
    r.reqs = scoreApp(data.spec, { shot: shotsBySlug[r.slug] || null, slug: r.slug, gaps: r.gaps });
  }
  return result;
}

// What the saved json keeps of a shot: the measurements and file names, not the heavy page data.
const keepShot = (r) => ({
  slug: r.slug, ok: r.ok, error: r.error || null, source: r.source, unmapped: r.unmapped, tabs: r.tabs, errors: r.errors.slice(0, 3),
  screens: r.screens.map((s) => ({ name: s.name, kind: s.kind, file: s.file, more: s.more, m: s.m })),
  empty: r.empty ? { name: r.empty.name, kind: r.empty.kind, file: r.empty.file, m: r.empty.m } : null,
});

export async function score({ dir, prompts, shots, label, out, seed, today, dark, model, reqsMd, log = console.log }) {
  if (!existsSync(dir)) throw new Error(`no run folder at ${dir}`);
  out = out ? path.resolve(out) : dir;
  mkdirSync(out, { recursive: true });
  const entries = readRun(dir);
  const result = scoreRun(entries, PROMPT_SETS[prompts]);
  const bySlug = new Map(entries.map((e) => [e.slug, e.data]));
  let shotResult = null;
  const shotsBySlug = {};
  if (shots) {
    const { takeShots } = await import('./shots.mjs');
    const valid = result.rows.filter((r) => r.valid).map((r) => ({ slug: r.slug, spec: bySlug.get(r.slug).spec }));
    shotResult = await takeShots(valid, { dir, out, label, seed: seed || 'realistic', today: today || TODAY, dark: !!dark, log });
    for (const s of shotResult.shots.filter((x) => x.ok)) shotsBySlug[s.slug] = s;
    log(`shots: ${shotResult.shots.filter((s) => s.ok).length}/${valid.length} apps; overview ${shotResult.sheet}`);
    const missed = shotResult.shots.filter((s) => !s.ok).map((s) => s.slug);
    if (missed.length) log(`WARNING: no shots for ${missed.join(', ')}; their screen requirements (2 4 6 8 12) are skipped, so the rates cover fewer apps. Run again.`);
  }
  addReqs(result, bySlug, shotsBySlug);
  for (const line of formatTable(result)) log(line);
  const rs = summarizeReqs(result.rows);
  log('', `requirements (${shots ? 'spec + screens' : 'spec only'}): ${REQUIREMENTS.map((q) => `${q.n}:${pct(rs.perReq[q.n].rate)}`).join(' ')}  overall ${pct(rs.overall)}`);
  const sources = Object.fromEntries(Object.entries(shotsBySlug).map(([slug, s]) => [slug, `${s.source}${s.unmapped.length ? `; no seed for ${s.unmapped.join(', ')}` : ''}`]));
  const json = {
    label, model: model || null, prompts, date: new Date().toISOString(), dir, today: shots ? (today || TODAY) : null, withShots: !!shots,
    ...result, shots: shotResult ? { sheet: shotResult.sheet, sheets: shotResult.sheets, apps: shotResult.shots.map(keepShot) } : null,
  };
  writeFileSync(path.join(out, `score-${label}.json`), JSON.stringify(json, null, 2));
  writeFileSync(path.join(out, `score-${label}.md`), renderMarkdown(result, { label, dir, shots: !!shotResult }));
  const md = renderReqsMarkdown(result.rows, { label, dir, today: shots ? (today || TODAY) : '', source: sources });
  writeFileSync(path.join(out, `reqs-${label}.md`), md);
  // The slim numbers tests/eval/compare.mjs reads (the full score json also carries every screen measurement).
  const slim = JSON.stringify({ label, model: model || null, date: json.date, today: json.today, withShots: !!shots, rows: result.rows.map((r) => ({ slug: r.slug, status: r.status, valid: r.valid, reqs: r.reqs })) }, null, 1);
  writeFileSync(path.join(out, `reqs-${label}.json`), slim);
  if (reqsMd) { writeFileSync(path.resolve(reqsMd), md); writeFileSync(path.resolve(reqsMd).replace(/\.md$/, '.json'), slim); }
  log(`wrote ${path.join(out, `score-${label}.json`)}, score-${label}.md, reqs-${label}.md and reqs-${label}.json${reqsMd ? `, ${reqsMd} (and .json)` : ''}`);
  return json;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2));
  await score({ ...opts, dir: path.resolve(opts.dir || path.join(here, 'out')) });
}
