// Writes tests/unit/fixtures/render-model-golden.json (see render-model-lib.mjs). Regenerate ONLY when a change to the
// starters' HTML is intended and reviewed.
//   node --import ./tests/setup.mjs tests/unit/fixtures/make-render-model-golden.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { freshDb, renderStarters } from './render-model-lib.mjs';

await freshDb();
const golden = renderStarters();
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'render-model-golden.json');
writeFileSync(file, `${JSON.stringify(golden, null, 1)}\n`);
console.log(`Wrote ${Object.keys(golden).length} entries to ${path.relative(process.cwd(), file)}`);
process.exit(0);
