#!/usr/bin/env node
// Short, token-cheap test summary for agents and people.
//   npm run check          unit tests (includes the release guards: prompt hashes allow-listed, VERSION == sw.js CACHE)
//   npm run check:all      unit + e2e (starts its own static server on a free port)
// Prints only counts and the names of failing tests (at most 20). Known local-only e2e failures are listed separately and
// don't fail the run; anything else does. Exit code 0 = good.
import { spawnSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';

// e2e tests that fail in this sandbox on every branch (main included) but pass in CI. Match on "file:line".
const KNOWN_LOCAL = ['floating-nav.spec.mjs:344', 'floating-nav.spec.mjs:376'];
const MAX = 20;
const wantE2e = process.argv.includes('--e2e');
let bad = false;

function unit() {
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--import', './tests/setup.mjs', 'tests/unit/*.test.mjs'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  const num = (k) => Number((out.match(new RegExp(`^# ${k} (\\d+)`, 'm')) || [])[1] || 0);
  // Leaf failures: a "not ok" line followed by a YAML block without "subtest failed".
  const lines = out.split('\n');
  const fails = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*not ok \d+ - (.*)$/);
    if (!m) continue;
    const block = lines.slice(i + 1, i + 12).join('\n');
    if (/subtest failed|subtests failed/.test(block)) continue;
    // "error: 'text'" on one line, or "error: |-" with the text on the next (YAML block style).
    const em = block.match(/^\s*error: (.*)$\n?(^.*$)?/m);
    let msg = em ? (/^[|>]-?$/.test(em[1].trim()) ? (em[2] || '') : em[1]) : '';
    msg = msg.trim().replace(/^'|'$/g, '');
    fails.push(`${m[1]}${msg ? ` — ${msg.slice(0, 160)}` : ''}`);
  }
  const pass = num('pass'); const fail = num('fail');
  console.log(`unit: ${pass} passed, ${fail} failed`);
  fails.slice(0, MAX).forEach((f) => console.log(`  FAIL ${f}`));
  if (fails.length > MAX) console.log(`  … and ${fails.length - MAX} more`);
  if (fail || r.status !== 0) bad = true;
}

const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });

async function e2e() {
  const port = await freePort();
  const srv = spawn(process.execPath, ['tests/serve.mjs'], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const dir = mkdtempSync(path.join(tmpdir(), 'ob-e2e-'));
  const file = path.join(dir, 'report.json');
  const env = { ...process.env, PW_PORT: String(port), PLAYWRIGHT_JSON_OUTPUT_NAME: file };
  if (!env.CHROME_PATH && existsSync('/opt/pw-browsers/chromium')) env.CHROME_PATH = '/opt/pw-browsers/chromium';
  spawnSync('npx', ['playwright', 'test', '--reporter=json', '--trace', 'off'], { env, stdio: 'ignore' });
  srv.kill();
  if (!existsSync(file)) { console.log('e2e: no report (Playwright did not run)'); bad = true; return; }
  const rep = JSON.parse(readFileSync(file, 'utf8'));
  const failed = []; let passed = 0; let skipped = 0;
  const walk = (suite) => {
    for (const s of suite.suites || []) walk(s);
    for (const spec of suite.specs || []) for (const t of spec.tests || []) {
      const st = t.results && t.results.length ? t.results[t.results.length - 1].status : 'skipped';
      if (t.status === 'skipped' || st === 'skipped') skipped++;
      else if (t.status === 'expected' || t.status === 'flaky') passed++;
      else failed.push({ where: `${path.basename(spec.file)}:${spec.line}`, title: spec.title, err: ((t.results.at(-1).error || {}).message || '').split('\n')[0].replace(/\u001b\[[0-9;]*m/g, '').slice(0, 160) });
    }
  };
  walk(rep);
  const known = failed.filter((f) => KNOWN_LOCAL.includes(f.where));
  const real = failed.filter((f) => !KNOWN_LOCAL.includes(f.where));
  console.log(`e2e: ${passed} passed, ${skipped} skipped, ${real.length} failed${known.length ? ` (+${known.length} known local-only)` : ''}`);
  real.slice(0, MAX).forEach((f) => console.log(`  FAIL ${f.where} ${f.title}${f.err ? ` — ${f.err}` : ''}`));
  if (real.length > MAX) console.log(`  … and ${real.length - MAX} more`);
  if (real.length) bad = true;
}

unit();
if (wantE2e) await e2e();
console.log(bad ? 'RESULT: FAIL' : 'RESULT: OK');
process.exit(bad ? 1 : 0);
