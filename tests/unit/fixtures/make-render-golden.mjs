// Writes tests/unit/fixtures/render-golden.json: the HTML of every screen of every gallery and seed spec, rendered by
// the current code with seeded rows and a pinned clock. Regenerate ONLY when a change to old blocks' HTML is intended
// and reviewed; toolkit-regression.test.mjs fails on any difference.
//   node --import ./tests/setup.mjs tests/unit/fixtures/make-render-golden.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { freshDb, renderAllGolden } from './render-golden-lib.mjs';

await freshDb();
const golden = renderAllGolden();
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'render-golden.json');
writeFileSync(file, `${JSON.stringify(golden, null, 1)}\n`);
const n = Object.keys(golden).length;
const throws = Object.entries(golden).filter(([, v]) => v.startsWith('THROWS')).map(([k]) => k);
console.log(`Wrote ${n} screens to ${path.relative(process.cwd(), file)}${throws.length ? `; throwing: ${throws.join(', ')}` : ''}`);
process.exit(0);
