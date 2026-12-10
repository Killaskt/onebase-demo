// L8: how well does a model read an import? Runs the real mapping prompt (js/import-ai.js) and the real photo prompt
// (js/import-photo.js) against fixtures with known answers, for each model you name, and prints a table to compare them:
// exact-match mapping %, photo row and cell accuracy, tokens and cost per call. This is how the Haiku-or-Sonnet choice
// for free import reading (MAP_MODEL, PHOTO_MODEL) gets made.
//
//   node --import ./tests/setup.mjs tests/eval/import-quality.mjs --models claude-haiku-5-5,claude-sonnet-5-5
//   options: --only map|photo   --runs N (repeat each case, default 1)   --verbose (one line per call)   --dry (no calls, no key)
//
// It spends money on YOUR key (ANTHROPIC_API_KEY, read from the environment only, never printed, never written anywhere) and
// talks to api.anthropic.com directly, so it is only ever run by hand: it refuses to start when CI is set. CI runs the
// scoring with recorded answers instead (tests/unit/import-quality.test.mjs) and never calls a model.
// The photos are made by tests/eval/make-photo-fixtures.mjs and are sent as PNG here (the app sends JPEG).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { askOwnKey } from '../../js/import-ai.js';
import { askPhotoOwnKey } from '../../js/import-photo.js';
import { TARGETS, MAP_CASES, PHOTO_CASES } from '../fixtures/import-quality.mjs';
import { runQuality, renderReport, planRun, scrub, pngSize } from './import-quality-lib.mjs';

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/import');
const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const dry = args.includes('--dry');
const key = process.env.ANTHROPIC_API_KEY || '';
const stop = (msg) => { console.error(scrub(msg, key)); process.exit(2); };

if (process.env.CI) stop('Refusing to run in CI. This calls a paid API with your own key; run it by hand.');
const models = (opt('--models') || 'claude-haiku-5-5,claude-sonnet-5-5').split(',').map((m) => m.trim()).filter(Boolean);
if (!models.length || !models.every((m) => /^[a-z0-9][a-z0-9.-]{2,63}$/.test(m))) stop('--models takes model ids separated by commas, like claude-haiku-5-5,claude-sonnet-5-5.');
const only = opt('--only');
if (only && only !== 'map' && only !== 'photo') stop('--only is map or photo.');
const runs = opt('--runs') ? Number(opt('--runs')) : 1;
if (!Number.isInteger(runs) || runs < 1 || runs > 5) stop('--runs is a whole number from 1 to 5.');
if (!dry && !key) stop('Set ANTHROPIC_API_KEY in your environment (it is never printed or stored), or use --dry to see the plan without calling anything.');

const readText = (f) => readFileSync(path.join(fixtures, f), 'utf8');
const readImage = (f) => { const buf = readFileSync(path.join(fixtures, f)); return { media_type: 'image/png', data: buf.toString('base64'), ...pngSize(buf) }; };
const common = { models, only, runs, mapCases: MAP_CASES, photoCases: PHOTO_CASES, targets: TARGETS, readText, readImage };

const plan = planRun(common);
console.log(`${dry ? 'Plan' : 'Running'}: ${plan[0].calls} call(s) per model, about ${plan.map((p) => `${p.model} $${p.estimatedUsd.toFixed(3)}`).join(', ')} (estimates).`);
if (dry) process.exit(0);

try {
  const result = await runQuality({
    ...common,
    callMap: (model, request, onUsage) => askOwnKey(request, { key, model, onUsage }),
    callPhoto: (model, request, onUsage) => askPhotoOwnKey(request, { key, model, onUsage }),
    log: (r) => process.stderr.write(`  ${r.model} ${r.kind} ${r.id}${r.error ? ` error: ${scrub(r.error, key)}` : ''}\n`),
  });
  console.log(`\n${scrub(renderReport(result, { verbose: args.includes('--verbose') }), key)}`);
} catch (e) { stop(`The run failed: ${(e && e.message) || e}`); }
