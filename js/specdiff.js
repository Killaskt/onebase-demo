// A short, human description of what changed between two specs. Pure; no DOM, no rows.
import { screensOf } from './spec.js';

const MAX_LINES = 6;
const q = (s) => `“${s}”`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const name = (s) => s.title || s.id;
const ident = (b) => b.title || b.label || b.text || b.slot || '';

function kindOf(b) {
  if (b.type === 'stats') return 'summary numbers';
  if (b.type === 'button') return `a button ${q(b.label || '')}`.trim();
  const base = { form: 'a form', chart: 'a chart', list: 'a list', note: 'a note' }[b.type] || `a ${b.type}`;
  return b.title && b.type !== 'note' ? `${base} ${q(b.title)}` : base;
}

function changed(a, b) {
  const t = b.title ? ` ${q(b.title)}` : '';
  if (b.type === 'form') {
    const n = (b.fields || []).length;
    if (n !== (a.fields || []).length) return `form now has ${n} field${n === 1 ? '' : 's'}`;
    return `updated the form${t}`;
  }
  if (b.type === 'chart') {
    if (a.kind !== b.kind) return `chart${t} is now a ${b.kind} chart`;
    return `updated the chart${t}`;
  }
  if (b.type === 'stats') {
    const n = (b.items || []).length;
    if (n !== (a.items || []).length) return `summary now shows ${n} number${n === 1 ? '' : 's'}`;
    return 'updated the summary numbers';
  }
  if (b.type === 'list') {
    if (a.limit !== b.limit && !same(a.sort, b.sort)) return `list${t} sorted and limited differently`;
    if (a.limit !== b.limit) return `list${t} now shows ${b.limit}`;
    if (!same(a.sort, b.sort)) return `list${t} is sorted differently`;
    if (!same(a.filter, b.filter)) return `list${t} is filtered differently`;
    return `updated the list${t}`;
  }
  if (b.type === 'button') return `button ${q(b.label || '')} changed`;
  if (b.type === 'note') return 'note text changed';
  return `updated ${kindOf(b)}`;
}

// Pair blocks of one screen: identical first, then same type and name, then same position and type.
function pairBlocks(before, after) {
  const pairs = [];
  const usedB = new Set();
  const usedA = new Set();
  const take = (test) => {
    after.forEach((a, i) => {
      if (usedA.has(i)) return;
      const j = before.findIndex((b, k) => !usedB.has(k) && test(b, a, k, i));
      if (j >= 0) { usedA.add(i); usedB.add(j); pairs.push([before[j], a]); }
    });
  };
  take((b, a) => same(a, b));
  take((b, a) => a.type === b.type && ident(a) === ident(b));
  take((b, a, k, i) => a.type === b.type && k === i);
  return {
    pairs,
    added: after.filter((_, i) => !usedA.has(i)),
    removed: before.filter((_, i) => !usedB.has(i)),
  };
}

export function diffSpecs(before, after) {
  if (!before || !after) return [];
  const lines = [];
  if (before.name !== after.name && after.name) lines.push(`Renamed to ${after.name}`);

  const bs = screensOf(before);
  const as = screensOf(after);
  const multi = Array.isArray(before.screens) && Array.isArray(after.screens);
  for (const s of as) if (!bs.some((x) => x.id === s.id)) lines.push(`Added screen: ${name(s)}`);
  for (const s of bs) if (!as.some((x) => x.id === s.id)) lines.push(`Removed screen: ${name(s)}`);
  for (const s of as) {
    const old = bs.find((x) => x.id === s.id);
    if (!old) continue;
    if (multi && old.title !== s.title && s.title) lines.push(`Renamed screen ${old.title || old.id} to ${s.title}`);
    const label = multi ? name(s) : 'Home';
    const d = pairBlocks(old.blocks || [], s.blocks || []);
    for (const [a, b] of d.pairs) if (!same(a, b)) lines.push(`${label}: ${changed(a, b)}`);
    for (const b of d.added) lines.push(`${label}: added ${kindOf(b)}`);
    for (const b of d.removed) lines.push(`${label}: removed ${kindOf(b)}`);
  }

  const bn = before.needs || [];
  for (const n of after.needs || []) {
    const old = bn.find((x) => x.slot === n.slot);
    if (!old) { lines.push(`New table access: ${n.slot}`); continue; }
    for (const c of n.columns || []) if (!(old.columns || []).some((x) => x.key === c.key)) lines.push(`New column: ${c.key} (${c.kind}) in ${n.slot}`);
    for (const c of old.columns || []) if (!(n.columns || []).some((x) => x.key === c.key)) lines.push(`Removed column: ${c.key} from ${n.slot}`);
    if (old.access !== n.access) lines.push(`${n.slot}: now ${n.access === 'delete' ? 'read, write and delete' : n.access === 'write' ? 'read and write' : 'read-only'}`);
  }
  for (const n of bn) if (!(after.needs || []).some((x) => x.slot === n.slot)) lines.push(`No longer uses: ${n.slot}`);

  if (lines.length <= MAX_LINES) return lines;
  return [...lines.slice(0, MAX_LINES - 1), `+${lines.length - (MAX_LINES - 1)} more`];
}
