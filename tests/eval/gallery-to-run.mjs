// Writes a gallery into a folder in run.mjs's output format, so score.mjs can score it with no model call. By default the
// Marketplace gallery (js/gallery.js); for the "legacy" prompts the frozen 0.5.1-era gallery (tests/fixtures/old-gallery.mjs),
// the baseline for distinctness. Only entries whose slug is in the chosen prompt set.
//   node --import ./tests/setup.mjs tests/eval/gallery-to-run.mjs <dir> [--prompts legacy|subset|north]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GALLERY } from '../../js/gallery.js';
import { OLD_GALLERY } from '../fixtures/old-gallery.mjs';
import { validateSpec } from '../../js/spec.js';
import { PROMPTS, LEGACY, SUBSET } from './prompts.mjs';

const SETS = { north: PROMPTS, legacy: LEGACY, subset: SUBSET };

// The run file for one gallery entry (brief and gaps were not kept in the gallery, so they are empty).
export function runFileOf(entry) {
  const chat = entry.chat || [];
  const say = (role) => (chat.find((m) => m.role === role) || {}).text || '';
  return { prompt: say('user'), reply: say('agent'), brief: null, errors: validateSpec(entry.spec), lint: [], gaps: [], source: `gallery:${entry.key}`, spec: entry.spec };
}

export function galleryToRun(dir, prompts, gallery = GALLERY) {
  mkdirSync(dir, { recursive: true });
  const slugs = new Set(prompts.map((p) => p.slug));
  const written = [];
  for (const g of gallery) {
    const slug = String(g.key).replace(/^gen-/, '');
    if (!slugs.has(slug)) continue;
    writeFileSync(path.join(dir, `${slug}.json`), JSON.stringify(runFileOf(g), null, 2));
    written.push(slug);
  }
  return written;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir || dir.startsWith('--')) throw new Error('usage: gallery-to-run.mjs <dir> [--prompts legacy|subset|north]');
  const pi = process.argv.indexOf('--prompts');
  const set = SETS[pi > 0 ? process.argv[pi + 1] : 'legacy'];
  if (!set) throw new Error('--prompts must be north, legacy or subset');
  const written = galleryToRun(path.resolve(dir), set, set === LEGACY ? OLD_GALLERY : GALLERY);
  console.log(`wrote ${written.length} run files to ${path.resolve(dir)}: ${written.join(', ')}`);
}
