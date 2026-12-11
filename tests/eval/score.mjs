// Scores an evaluation run: reads the JSON files tests/eval/run.mjs wrote (one per prompt), prints a scorecard and the
// distinctness summary, and writes <dir>/score-<label>.json and .md. With --shots, also saves phone screenshots of each
// valid app's home screen (light and dark) and a contact sheet. No model calls, no network beyond 127.0.0.1.
//   node --import ./tests/setup.mjs tests/eval/score.mjs [--dir tests/eval/out] [--prompts north|legacy|subset] [--shots] [--label baseline]
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROMPTS, LEGACY, SUBSET } from './prompts.mjs';
import { scoreRun, formatTable, renderMarkdown, parseArgs } from './score-lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PROMPT_SETS = { north: PROMPTS, legacy: LEGACY, subset: SUBSET };

// [{ slug, data }] for every run output in dir (score files and anything unreadable are skipped).
export function readRun(dir) {
  return readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('score-')).sort().flatMap((f) => {
    try { return [{ slug: f.slice(0, -5), data: JSON.parse(readFileSync(path.join(dir, f), 'utf8')) }]; }
    catch (e) { console.log(`skip ${f}: ${e.message}`); return []; }
  });
}

export async function score({ dir, prompts, shots, label, log = console.log }) {
  if (!existsSync(dir)) throw new Error(`no run folder at ${dir}`);
  const entries = readRun(dir);
  const result = scoreRun(entries, PROMPT_SETS[prompts]);
  for (const line of formatTable(result)) log(line);
  let shotResult = null;
  if (shots) {
    const { takeShots } = await import('./shots.mjs');
    const bySlug = new Map(entries.map((e) => [e.slug, e.data]));
    const valid = result.rows.filter((r) => r.valid).map((r) => ({ slug: r.slug, spec: bySlug.get(r.slug).spec }));
    shotResult = await takeShots(valid, { dir, label, log });
    log(`shots: ${shotResult.shots.filter((s) => s.ok).length}/${valid.length} apps; sheet ${shotResult.sheet}`);
  }
  const json = { label, prompts, date: new Date().toISOString(), dir, ...result, shots: shotResult };
  writeFileSync(path.join(dir, `score-${label}.json`), JSON.stringify(json, null, 2));
  writeFileSync(path.join(dir, `score-${label}.md`), renderMarkdown(result, { label, dir, shots: !!shotResult }));
  log(`wrote ${path.join(dir, `score-${label}.json`)} and score-${label}.md`);
  return json;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2));
  await score({ ...opts, dir: path.resolve(opts.dir || path.join(here, 'out')) });
}
