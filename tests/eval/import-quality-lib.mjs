// Scoring and reporting for the AI import quality test (tests/eval/import-quality.mjs, L8). Pure: the calls to a model are
// passed in (callMap, callPhoto), so the tests can run the whole thing with recorded answers and no network.
import { inferColumns, parseSource, validateMapping, fillDateFormats, normCell } from '../../js/import.js';
import { buildMapRequest, estimateMapCost, normUsage } from '../../js/import-ai.js';
import { buildPhotoRequest, estimatePhotoCost, checkPhotoTable } from '../../js/import-photo.js';
import { costUsd } from '../../js/ai-prices.js';

const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Hide an API key wherever it might appear (error messages, response bodies).
export const scrub = (text, key) => {
  let s = String(text == null ? '' : text);
  if (key && key.length > 6) s = s.split(key).join('***');
  return s.replace(/sk-ant-[A-Za-z0-9_-]{6,}/g, '***');
};

// ---------- mapping ----------

// got: the model's mapping object (or null). Compared as the app would use it: dates without a format get the file's own
// or MDY, then the strict check against the real tables. Returns { valid, exact, hits, total } over the file's columns.
export function scoreMapping(got, expected, { headers, cols, targets }) {
  const want = validateMapping(expected, headers, targets);
  if (!want.ok) throw new Error(`The expected mapping does not validate: ${want.errors[0]}`);
  const total = headers.length;
  if (!got) return { valid: false, exact: false, hits: 0, total };
  const v = validateMapping(fillDateFormats(got, cols, 'MDY'), headers, targets);
  if (!v.ok) return { valid: false, exact: false, hits: 0, total };
  const sameTarget = eq(v.mapping.target, want.mapping.target);
  const hits = headers.filter((h) => eq(v.mapping.columns[h], want.mapping.columns[h])).length;
  return { valid: true, exact: sameTarget && hits === total, hits, total, wrongTable: !sameTarget };
}

// ---------- photo rows ----------

const cellEq = (a, b) => normCell(a) === normCell(b);
// got: { columns, rows } | null. Scored on the expected columns only. Each expected row takes the unused row it matches best.
// -> { valid, rowsExact, rowsExpected, rowsGot, rowScore, cellHits, cellTotal }
export function scoreTable(got, expected) {
  const cellTotal = expected.rows.length * expected.columns.length;
  if (!got) return { valid: false, rowsExact: 0, rowsExpected: expected.rows.length, rowsGot: 0, rowScore: 0, cellHits: 0, cellTotal };
  const at = expected.columns.map((c) => got.columns.indexOf(c));
  const pick = (row, i) => (at[i] < 0 ? null : row[at[i]]);
  const used = new Set();
  const hitsOf = (want, row) => want.filter((v, k) => cellEq(v, pick(row, k))).length;
  let rowsExact = 0; let cellHits = 0;
  // Rows that match completely are paired first, so a row that only shares a date can never take one that a later row needs.
  const left = [];
  for (const want of expected.rows) {
    const ri = got.rows.findIndex((row, k) => !used.has(k) && hitsOf(want, row) === want.length);
    if (ri >= 0) { used.add(ri); rowsExact++; cellHits += want.length; } else left.push(want);
  }
  for (const want of left) {
    let best = -1; let bestHits = 0;
    got.rows.forEach((row, ri) => { if (!used.has(ri)) { const h = hitsOf(want, row); if (h > bestHits) { best = ri; bestHits = h; } } });
    if (best >= 0) { used.add(best); cellHits += bestHits; }
  }
  return { valid: true, rowsExact, rowsExpected: expected.rows.length, rowsGot: got.rows.length, rowScore: rowsExact / Math.max(expected.rows.length, got.rows.length), cellHits, cellTotal };
}

// ---------- the run ----------

const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '–');
const usd = (v) => (v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(3)}`);

// readText(file) -> string; readImage(file) -> { media_type, data (base64), width, height };
// callMap(model, request, onUsage) -> the model's mapping object | null; callPhoto(model, request, onUsage) -> { columns, rows } | null
export async function runQuality({ models, only = null, runs = 1, mapCases, photoCases, targets, readText, readImage, callMap, callPhoto, log = () => {} }) {
  const details = [];
  for (const model of models) {
    for (const [kind, list] of [['map', only === 'photo' ? [] : mapCases], ['photo', only === 'map' ? [] : photoCases]]) {
      for (const c of list) {
        for (let run = 1; run <= runs; run++) {
          let usage = { input_tokens: 0, output_tokens: 0 };
          const onUsage = (u) => { usage = normUsage(u); };
          const row = { model, kind, id: c.id, run, error: null };
          try {
            if (kind === 'map') {
              const r = parseSource(readText(c.file), { name: c.name });
              if (!r.ok) throw new Error(r.error);
              const cols = inferColumns(r.headers, r.rows);
              const request = buildMapRequest({ parsed: { headers: r.headers, rows: r.rows }, cols, targets, sendSamples: true });
              Object.assign(row, scoreMapping(await callMap(model, request, onUsage), c.expected, { headers: r.headers, cols, targets }));
            } else {
              const img = readImage(c.file);
              const request = buildPhotoRequest({ image: img, target: c.target });
              Object.assign(row, scoreTable(checkPhotoTable(await callPhoto(model, request, onUsage), c.target), c.expected));
            }
          } catch (e) { row.error = String(e && e.message || e); row.valid = false; }
          row.input = usage.input_tokens; row.output = usage.output_tokens;
          row.cost = costUsd(model, usage.input_tokens, usage.output_tokens);
          details.push(row);
          log(row);
        }
      }
    }
  }
  return { details, perModel: models.map((m) => summarize(m, details.filter((d) => d.model === m))) };
}

export function summarize(model, rows) {
  const maps = rows.filter((r) => r.kind === 'map'); const photos = rows.filter((r) => r.kind === 'photo');
  const sum = (a, k) => a.reduce((x, r) => x + (r[k] || 0), 0);
  const calls = rows.length;
  return {
    model, calls, errors: rows.filter((r) => r.error).length,
    mapCases: maps.length, mapExact: maps.filter((r) => r.exact).length, mapHits: sum(maps, 'hits'), mapTotal: sum(maps, 'total'), mapInvalid: maps.filter((r) => !r.valid).length,
    photoCases: photos.length, photoRowScore: photos.length ? sum(photos, 'rowScore') / photos.length : null, photoCellHits: sum(photos, 'cellHits'), photoCellTotal: sum(photos, 'cellTotal'), photoInvalid: photos.filter((r) => !r.valid).length,
    avgIn: calls ? Math.round(sum(rows, 'input') / calls) : 0, avgOut: calls ? Math.round(sum(rows, 'output') / calls) : 0,
    totalCost: sum(rows, 'cost'), avgCost: calls ? sum(rows, 'cost') / calls : 0,
  };
}

const pad = (s, n, right = false) => (right ? String(s).padStart(n) : String(s).padEnd(n));
function table(head, body) {
  const w = head.map((h, i) => Math.max(h.length, ...body.map((r) => String(r[i]).length)));
  const line = (r) => r.map((c, i) => pad(c, w[i], i > 0)).join('  ');
  return [line(head), w.map((n) => '-'.repeat(n)).join('  '), ...body.map(line)].join('\n');
}

export function renderReport({ perModel, details }, { verbose = false } = {}) {
  const head = ['model', 'map exact', 'map cols', 'photo rows', 'photo cells', 'invalid', 'errors', 'in tok', 'out tok', '$/call', 'total'];
  const body = perModel.map((m) => [m.model, m.mapCases ? `${m.mapExact}/${m.mapCases} ${pct(m.mapExact, m.mapCases)}` : '–', pct(m.mapHits, m.mapTotal),
    m.photoCases ? pct(Math.round(m.photoRowScore * 1000), 1000) : '–', pct(m.photoCellHits, m.photoCellTotal), m.mapInvalid + m.photoInvalid, m.errors, m.avgIn, m.avgOut, usd(m.avgCost), usd(m.totalCost)]);
  const out = [table(head, body)];
  if (verbose) {
    out.push('', table(['model', 'kind', 'case', 'result', 'in', 'out', 'cost'], details.map((d) => [d.model, d.kind, d.id,
      d.error ? `error: ${d.error.slice(0, 60)}` : d.kind === 'map' ? (d.valid ? `${d.exact ? 'exact' : `${d.hits}/${d.total} cols${d.wrongTable ? ', wrong table' : ''}`}` : 'invalid') : (d.valid ? `${d.rowsExact}/${d.rowsExpected} rows, ${d.cellHits}/${d.cellTotal} cells${d.rowsGot !== d.rowsExpected ? `, ${d.rowsGot} read` : ''}` : 'no rows'),
      d.input, d.output, usd(d.cost)])));
  }
  return out.join('\n');
}

// What a run would cost before anything is sent: the same estimates the app uses for its cost question.
export function planRun({ models, only = null, runs = 1, mapCases, photoCases, targets, readText, readImage }) {
  return models.map((model) => {
    let calls = 0; let usdTotal = 0;
    if (only !== 'photo') for (const c of mapCases) {
      const r = parseSource(readText(c.file), { name: c.name });
      const request = buildMapRequest({ parsed: { headers: r.headers, rows: r.rows }, cols: inferColumns(r.headers, r.rows), targets, sendSamples: true });
      usdTotal += estimateMapCost(request, { path: 'own', model }).usd * runs; calls += runs;
    }
    if (only !== 'map') for (const c of photoCases) {
      const img = readImage(c.file);
      usdTotal += estimatePhotoCost({ image: img, request: buildPhotoRequest({ image: img, target: c.target }) }, { path: 'own', model }).usd * runs; calls += runs;
    }
    return { model, calls, estimatedUsd: usdTotal };
  });
}

// Width and height of a PNG from its header, for the estimate.
export const pngSize = (buf) => ({ width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) });
