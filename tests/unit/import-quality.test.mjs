// The AI import quality test harness (L8): fixtures, scoring, the comparison table and the guards on the command, all with
// recorded answers. No model is called and no network is used here; the command itself refuses to run in CI.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateMapping, parseSource, inferColumns } from '../../js/import.js';
import { TARGETS, MAP_CASES, PHOTO_CASES } from '../fixtures/import-quality.mjs';
import { scoreMapping, scoreTable, runQuality, renderReport, planRun, scrub, pngSize, summarize } from '../eval/import-quality-lib.mjs';
import { costUsd } from '../../js/ai-prices.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixtures = path.join(root, 'tests/fixtures/import');
const readText = (f) => readFileSync(path.join(fixtures, f), 'utf8');
const readImage = (f) => { const b = readFileSync(path.join(fixtures, f)); return { media_type: 'image/png', data: b.toString('base64'), ...pngSize(b) }; };
const common = { mapCases: MAP_CASES, photoCases: PHOTO_CASES, targets: TARGETS, readText, readImage };
const clone = (o) => JSON.parse(JSON.stringify(o));

describe('fixtures', () => {
  test('the three CSVs have expected mappings that are valid against the tables', () => {
    assert.deepEqual(MAP_CASES.map((c) => c.file), ['strong-workouts.csv', 'bank-dmy.csv', 'goodreads.csv']);
    for (const c of MAP_CASES) {
      const r = parseSource(readText(c.file), { name: c.name });
      assert.ok(r.ok, c.id);
      assert.equal(Object.keys(c.expected.columns).length, r.headers.length, `${c.id} covers every column`);
      const v = validateMapping(c.expected, r.headers, TARGETS);
      assert.ok(v.ok, `${c.id}: ${v.errors}`);
    }
  });
  test('the photos exist, are small PNGs, and their expected rows fit the table they are read for', () => {
    assert.ok(PHOTO_CASES.length >= 2 && PHOTO_CASES.length <= 3);
    for (const c of PHOTO_CASES) {
      const buf = readFileSync(path.join(fixtures, c.file));
      assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], c.id);
      assert.ok(buf.length < 150 * 1024, `${c.id} is ${buf.length} bytes`);
      const { width, height } = pngSize(buf);
      assert.ok(width > 100 && width <= 1568 && height > 100 && height <= 1568, c.id);
      const real = new Set(c.target.columns.map((x) => x.name));
      for (const col of c.expected.columns) assert.ok(real.has(col), `${c.id}: ${col}`);
      for (const row of c.expected.rows) assert.equal(row.length, c.expected.columns.length);
      for (const row of c.expected.rows) c.expected.columns.forEach((col, i) => {
        const kind = c.target.columns.find((x) => x.name === col).kind;
        if (kind === 'number') assert.equal(typeof row[i], 'number');
        if (kind === 'date') assert.match(row[i], /^\d{4}-\d{2}-\d{2}$/);
      });
    }
  });
});

describe('scoring a mapping', () => {
  const c = MAP_CASES[0];
  const r = parseSource(readText(c.file), { name: c.name });
  const ctx = { headers: r.headers, cols: inferColumns(r.headers, r.rows), targets: TARGETS };
  test('the expected answer is exact; a date without a format reads from the file', () => {
    assert.deepEqual(scoreMapping(clone(c.expected), c.expected, ctx), { valid: true, exact: true, hits: 7, total: 7, wrongTable: false });
    const noFmt = clone(c.expected); delete noFmt.columns.Date.dateFormat;
    assert.equal(scoreMapping(noFmt, c.expected, ctx).exact, true);
  });
  test('one wrong column is not exact but counts the others; the wrong table is flagged', () => {
    const m = clone(c.expected); m.columns['Workout Name'] = { to: 'note', as: 'text' }; m.columns.Notes = null;
    assert.deepEqual(scoreMapping(m, c.expected, ctx), { valid: true, exact: false, hits: 5, total: 7, wrongTable: false });
    const w = { target: { interfaceId: 'iexp', table: 'expenses' }, columns: Object.fromEntries(r.headers.map((h) => [h, null])) };
    w.columns.Date = { to: 'date', as: 'date', dateFormat: 'YMD' };
    const s = scoreMapping(w, c.expected, ctx);
    assert.equal(s.exact, false); assert.equal(s.wrongTable, true);
  });
  test('an answer that does not validate, or none, scores zero and is counted invalid', () => {
    const bad = clone(c.expected); bad.columns.Weight.to = 'password';
    assert.deepEqual(scoreMapping(bad, c.expected, ctx), { valid: false, exact: false, hits: 0, total: 7 });
    assert.equal(scoreMapping(null, c.expected, ctx).valid, false);
  });
});

describe('scoring photo rows', () => {
  const e = PHOTO_CASES[0].expected;
  test('the right table is 100% on rows and cells; row order and numbers as text do not matter', () => {
    const exact = { columns: e.columns, rows: e.rows };
    assert.deepEqual(scoreTable(exact, e), { valid: true, rowsExact: 3, rowsExpected: 3, rowsGot: 3, rowScore: 1, cellHits: 9, cellTotal: 9 });
    const shuffled = { columns: ['amount', 'description', 'date'], rows: [...e.rows].reverse().map(([d, n, a]) => [String(a), n, d]) };
    assert.equal(scoreTable(shuffled, e).rowScore, 1);
  });
  test('a wrong cell, a missing row, extra rows and a missing column are each counted', () => {
    const wrongCell = { columns: e.columns, rows: e.rows.map((r, i) => (i === 0 ? [r[0], r[1], 4.6] : r)) };
    assert.deepEqual([scoreTable(wrongCell, e).rowsExact, scoreTable(wrongCell, e).cellHits], [2, 8]);
    const missing = { columns: e.columns, rows: e.rows.slice(0, 2) };
    assert.equal(scoreTable(missing, e).rowScore, 2 / 3);
    const extra = { columns: e.columns, rows: [...e.rows, ['2024-03-13', 'TOTAL', 10.45]] };
    const s = scoreTable(extra, e);
    assert.equal(s.rowsExact, 3); assert.equal(s.rowScore, 3 / 4);
    const noCol = { columns: ['date', 'description'], rows: e.rows.map((r) => [r[0], r[1]]) };
    assert.deepEqual([scoreTable(noCol, e).rowsExact, scoreTable(noCol, e).cellHits], [0, 6]);
    assert.deepEqual(scoreTable(null, e), { valid: false, rowsExact: 0, rowsExpected: 3, rowsGot: 0, rowScore: 0, cellHits: 0, cellTotal: 9 });
  });
});

describe('running it and comparing models, with recorded answers', () => {
  const mapAnswer = (req) => clone(MAP_CASES.find((c) => Object.keys(c.expected.columns).join() === req.columns.map((x) => x.name).join()).expected);
  test('perfect answers: 100% everywhere, and tokens and cost are summed per model at that model\'s price', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error('the quality harness must not touch the network in tests'); };
    try {
      const calls = { map: 0, photo: 0 };
      const res = await runQuality({
        ...common, models: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
        callMap: async (m, req, u) => { calls.map++; u({ input_tokens: m.includes('haiku') ? 900 : 1100, output_tokens: 150 }); return mapAnswer(req); },
        callPhoto: async (m, req, u) => { u({ input_tokens: 2500, output_tokens: 300 }); const c = PHOTO_CASES[calls.photo++ % 3]; return { columns: c.expected.columns, rows: c.expected.rows }; },
      });
      assert.deepEqual(calls, { map: 6, photo: 6 });
      const [h, s] = res.perModel;
      assert.equal(h.mapExact, 3); assert.equal(h.mapHits, h.mapTotal); assert.equal(h.photoRowScore, 1); assert.equal(h.photoCellHits, h.photoCellTotal);
      assert.equal(h.calls, 6); assert.equal(h.errors, 0);
      assert.equal(h.avgIn, Math.round((3 * 900 + 3 * 2500) / 6)); assert.equal(h.avgOut, Math.round((3 * 150 + 3 * 300) / 6));
      assert.ok(Math.abs(h.totalCost - (3 * costUsd('claude-haiku-5-5', 900, 150) + 3 * costUsd('claude-haiku-5-5', 2500, 300))) < 1e-12);
      assert.ok(s.totalCost > h.totalCost * 5, 'Sonnet costs more than Haiku for the same tokens');
    } finally { globalThis.fetch = realFetch; }
  });
  test('a weaker model shows lower scores side by side in the table', async () => {
    let n = 0;
    const res = await runQuality({
      ...common, models: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
      callMap: async (model, req, u) => { u({ input_tokens: 1000, output_tokens: 100 }); const exp = clone(MAP_CASES.find((c) => Object.keys(c.expected.columns).join() === req.columns.map((x) => x.name).join()).expected); if (model.includes('haiku')) { const k = Object.keys(exp.columns).find((x) => exp.columns[x]); exp.columns[k] = null; } return exp; },
      callPhoto: async (model, req, u) => { u({ input_tokens: 2000, output_tokens: 200 }); const c = PHOTO_CASES[n++ % 3]; return { columns: c.expected.columns, rows: model.includes('haiku') ? c.expected.rows.slice(1) : c.expected.rows }; },
    });
    const [h, s] = res.perModel;
    assert.equal(s.mapExact, 3); assert.equal(h.mapExact, 0);
    assert.ok(h.photoRowScore < 1 && s.photoRowScore === 1);
    const text = renderReport(res);
    assert.match(text, /^model +map exact +map cols +photo rows +photo cells +invalid +errors +in tok +out tok +\$\/call +total/);
    assert.match(text, /claude-haiku-5-5 +0\/3 0%/);
    assert.match(text, /claude-sonnet-5-5 +3\/3 100% +100% +100% +100%/);
    assert.match(renderReport(res, { verbose: true }), /claude-haiku-5-5 +photo +receipt +2\/3 rows/);
  });
  test('--only, --runs, errors and invalid answers are counted without stopping the run', async () => {
    const res = await runQuality({
      ...common, models: ['m-one'], only: 'map', runs: 2,
      callMap: async () => { throw new Error('boom sk-ant-api03-ABCDEFGHIJ'); },
      callPhoto: async () => { throw new Error('never'); },
    });
    assert.equal(res.details.length, 6);
    assert.equal(res.perModel[0].errors, 6); assert.equal(res.perModel[0].mapExact, 0);
    assert.ok(res.details.every((d) => d.kind === 'map' && d.valid === false));
    const onlyPhoto = await runQuality({ ...common, models: ['m'], only: 'photo', callMap: async () => null, callPhoto: async () => null });
    assert.equal(onlyPhoto.details.length, 3); assert.equal(onlyPhoto.perModel[0].photoInvalid, 3);
    assert.equal(summarize('x', []).calls, 0);
  });
  test('the plan estimates a run without calling anything, and Sonnet is dearer than Haiku', () => {
    const [h, s] = planRun({ ...common, models: ['claude-haiku-5-5', 'claude-sonnet-5-5'] });
    assert.equal(h.calls, 6);
    assert.ok(s.estimatedUsd > h.estimatedUsd && h.estimatedUsd > 0);
    assert.equal(planRun({ ...common, models: ['m'], only: 'map', runs: 3 })[0].calls, 9);
  });
});

describe('the command', () => {
  const run = (args, env) => spawnSync(process.execPath, ['--import', './tests/setup.mjs', 'tests/eval/import-quality.mjs', ...args], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME || '', ...env }, timeout: 60000 });
  const KEY = 'sk-ant-api03-THISISNOTAREALKEY1234567890';
  test('it refuses to run in CI, with or without a key, and says so', () => {
    for (const args of [[], ['--dry'], ['--models', 'claude-haiku-5-5']]) {
      const r = run(args, { CI: 'true', ANTHROPIC_API_KEY: KEY });
      assert.equal(r.status, 2);
      assert.match(r.stderr, /Refusing to run in CI/);
      assert.equal(r.stdout, '');
      assert.doesNotMatch(r.stdout + r.stderr, new RegExp(KEY));
    }
  });
  test('without a key it asks for one and calls nothing; --dry needs none and prints the plan', () => {
    let r = run([], {});
    assert.equal(r.status, 2); assert.match(r.stderr, /Set ANTHROPIC_API_KEY/);
    r = run(['--dry', '--models', 'claude-haiku-5-5,claude-sonnet-5-5'], {});
    assert.equal(r.status, 0); assert.match(r.stdout, /Plan: 6 call\(s\) per model/); assert.match(r.stdout, /claude-haiku-5-5 \$0\.\d+, claude-sonnet-5-5 \$0\.\d+/);
  });
  test('the key is never printed, even when the arguments are wrong', () => {
    for (const args of [['--models', `claude-haiku-5-5,${KEY}`], ['--models', 'BAD MODEL'], ['--only', 'x'], ['--runs', '99'], ['--dry']]) {
      const r = run(args, { ANTHROPIC_API_KEY: KEY });
      assert.doesNotMatch(r.stdout + r.stderr, /THISISNOTAREALKEY/, args.join(' '));
    }
    assert.equal(run(['--models', 'a b'], { ANTHROPIC_API_KEY: KEY }).status, 2);
    assert.equal(run(['--dry'], { ANTHROPIC_API_KEY: KEY }).status, 0);
  });
  test('scrub hides keys wherever they appear', () => {
    assert.equal(scrub(`oops ${KEY} and again ${KEY}`, KEY), 'oops *** and again ***');
    assert.equal(scrub('header x-api-key: sk-ant-api03-OTHERKEY12345', ''), 'header x-api-key: ***');
    assert.equal(scrub(null, KEY), '');
  });
  test('it is not part of the unit test glob or the CI scripts, and the source reads the key only from the environment', () => {
    const src = readFileSync(path.join(root, 'tests/eval/import-quality.mjs'), 'utf8');
    assert.match(src, /process\.env\.ANTHROPIC_API_KEY/);
    assert.doesNotMatch(src, /console\.(log|error)\([^)]*\bkey\b(?!\s*\))/);
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    assert.doesNotMatch(pkg.scripts.test + pkg.scripts['test:unit'] + pkg.scripts['test:e2e'], /import-quality/);
  });
});
