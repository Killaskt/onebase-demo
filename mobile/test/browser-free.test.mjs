// The shared modules the phone uses must not need a browser. Two checks:
//  1. each one imports in Node (no window, no document, no localStorage) through the loader;
//  2. a source scan: no top-level (module-load-time) use of window / document / localStorage / sessionStorage /
//     navigator / indexedDB, in these modules or any local module they import.
// The scan is deliberately simple, not a parser: it blanks comments, strings and regex-free template text, then walks
// brace depth and only looks at code at depth 0 (outside every function/class/object body). Use inside a function
// body is allowed (it only runs when called, and the phone never calls the browser-only ones). A bare `typeof window`
// guard is allowed. If this test fails on a new line, move the browser access inside a function.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as db from '../src/db.js';
import { openTestDatabase } from './sqlite-node.mjs';

const JS = path.resolve(fileURLToPath(import.meta.url), '../../../js');
const MODULES = ['seed', 'spec', 'starters', 'rows', 'import', 'import-store', 'connectors', 'connector-health', 'toolkit', 'values', 'base', 'look', 'render-model', 'render', 'render-actions', 'tools'];
const BROWSER = /\b(window|document|localStorage|sessionStorage|navigator|indexedDB|location|self)\b/;

test('Node has no browser globals (so the import test is meaningful)', () => {
  for (const g of ['window', 'document', 'localStorage', 'sessionStorage', 'indexedDB']) assert.equal(typeof globalThis[g], 'undefined', g);
});

for (const m of MODULES) {
  test(`js/${m}.js imports in Node`, async () => {
    db.useDatabase(openTestDatabase());
    const mod = await import(`../../js/${m}.js`);
    assert.ok(Object.keys(mod).length > 0, 'exports something');
  });
}

// Blank comments and string/template contents but keep newlines and braces outside them, so depth tracking is honest.
function blank(src) {
  let out = '', i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') out += '\n'; i++; } i += 2; continue; }
    if (c === '"' || c === "'") { i++; while (i < n && src[i] !== c) { if (src[i] === '\\') i++; i++; } i++; out += '""'; continue; }
    if (c === '`') { // template: skip text, but keep code inside ${ ... } at the current depth by recursing on it
      i++; out += '``';
      while (i < n && src[i] !== '`') {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '$' && src[i + 1] === '{') {
          let depth = 1, j = i + 2;
          while (j < n && depth) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; }
          out += blank(src.slice(i + 2, j - 1)).replace(/[{}]/g, ' '); i = j; continue;
        }
        if (src[i] === '\n') out += '\n';
        i++;
      }
      i++; continue;
    }
    // A regex literal like /[{]/ would confuse brace depth; treat `/.../` after ( , = : [ ! & | ? { } ; or line start as one.
    if (c === '/' && /[(,=:[!&|?{};\n]\s*$/.test(out.slice(-12) || '\n')) {
      let j = i + 1, inClass = false;
      while (j < n && src[j] !== '\n' && (src[j] !== '/' || inClass)) { if (src[j] === '\\') j++; else if (src[j] === '[') inClass = true; else if (src[j] === ']') inClass = false; j++; }
      if (src[j] === '/') { i = j + 1; while (/[a-z]/.test(src[i] || '')) i++; out += '/r/'; continue; }
    }
    out += c; i++;
  }
  return out;
}

export function topLevelBrowserUse(src) {
  const code = blank(src);
  const hits = [];
  let depth = 0, line = 1, buf = '', bufLine = 1;
  const flush = () => {
    const s = buf.replace(/typeof\s+(window|document|localStorage|sessionStorage|navigator|indexedDB|self)\b/g, '');
    if (BROWSER.test(s)) hits.push(`line ${bufLine}: ${buf.trim().slice(0, 80)}`);
    buf = ''; bufLine = line;
  };
  for (const ch of code) {
    if (ch === '\n') line++;
    if (ch === '{' || ch === '(' || ch === '[') { if (depth === 0) flush(); depth++; continue; }
    if (ch === '}' || ch === ')' || ch === ']') { depth = Math.max(0, depth - 1); if (depth === 0) bufLine = line; continue; }
    if (depth === 0) { if (!buf.trim()) bufLine = line; buf += ch; }
  }
  flush();
  return hits;
}

test('the scanner itself catches top-level use and allows use inside functions', () => {
  assert.equal(topLevelBrowserUse('const a = window.innerWidth;').length, 1);
  assert.equal(topLevelBrowserUse('document.addEventListener("x", () => {});').length, 1);
  assert.equal(topLevelBrowserUse('const s = localStorage.getItem("k");').length, 1);
  assert.equal(topLevelBrowserUse('const a = (typeof window !== "undefined") ? 1 : 2;').length, 0);
  assert.equal(topLevelBrowserUse('export function f() { return window.innerWidth + document.title; }').length, 0);
  assert.equal(topLevelBrowserUse('const f = () => { localStorage.setItem("a", "b"); };').length, 0);
  assert.equal(topLevelBrowserUse('// window\n/* document */\nconst s = "window";').length, 0);
  assert.equal(topLevelBrowserUse('const t = `a ${1} window`;').length, 0);
  assert.equal(topLevelBrowserUse('const re = /[{]window/;\nconst x = 1;').length, 0);
});

function localImports(file, seen) {
  if (seen.has(file)) return;
  seen.add(file);
  const src = readFileSync(path.join(JS, file), 'utf8');
  for (const m of src.matchAll(/(?:import|export)\s[^'"]*?from\s*'\.\/([\w-]+\.js)'/g)) localImports(m[1], seen);
  for (const m of src.matchAll(/import\s*\(\s*'\.\/([\w-]+\.js)'\s*\)/g)) void m; // dynamic imports run only when called
}

test('no top-level browser access in the shared modules or anything they import', () => {
  const files = new Set();
  for (const m of MODULES) localImports(`${m}.js`, files);
  files.delete('db.js'); // swapped for src/db.js on the phone
  assert.ok(files.size >= MODULES.length);
  const bad = {};
  for (const f of files) {
    const hits = topLevelBrowserUse(readFileSync(path.join(JS, f), 'utf8'));
    if (hits.length) bad[f] = hits;
  }
  assert.deepEqual(bad, {});
});
