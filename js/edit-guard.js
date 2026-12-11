// Guard for edits made by the cheaper free-path model (Haiku). Pure; no DOM, no rows.
// guardEdit(before, after, { allow, request }) returns a list of short problems; empty means the edit is fine to apply.
// A problem on the free path sends the same edit once to Sonnet (see askModel in agent.js and docs/ai-server.md).
// Scoring was validated on a real Haiku-vs-Sonnet eval: tests/eval/edit-eval.mjs.
import { validateSpec, screensOf, accessRank } from './spec.js';
import { lintSpec, isHint, requirementErrors } from './lint.js';

// Every (slot, column) a block reads or writes, collected from the spec's JSON: "col" keys anywhere (form fields, stats items,
// sort, filter, where), x/y/by of charts, the cols of lists and cards, and "reorder". The slot is the nearest enclosing "slot".
export function refsOf(spec) {
  const refs = new Set();
  const walk = (n, slot) => {
    if (Array.isArray(n)) { n.forEach((x) => walk(x, slot)); return; }
    if (!n || typeof n !== 'object') return;
    const s = typeof n.slot === 'string' ? n.slot : slot;
    if (s) {
      for (const k of ['col', 'x', 'y', 'by', 'reorder']) if (typeof n[k] === 'string') refs.add(`${s}.${n[k]}`);
      if (n.cols && typeof n.cols === 'object') for (const v of Object.values(n.cols)) if (typeof v === 'string') refs.add(`${s}.${v}`);
    }
    for (const v of Object.values(n)) walk(v, s);
  };
  for (const s of screensOf(spec)) walk(s.blocks, null);
  return refs;
}

// The request asks for something to go away or change shape: remove, delete, drop, rename, replace, get rid of, without.
// Deliberately simple and safe: when it matches, the "lost something" checks are skipped (the person asked for it), but the
// spec must still be valid and must not add new lint problems. Word check on the message only; no attempt to work out what.
const REMOVAL_WORDS = /\b(remov\w*|delet\w*|drop\w*|renam\w*|replac\w*|get(?:ting)? rid of|got rid of|without)\b/i;
export const asksToRemove = (request) => REMOVAL_WORDS.test(String(request || ''));

// What an edit lost that nobody asked to lose. `allow` = { cols: ['slot.key'], slots: [], screens: [], access: true } names removals
// the caller knows were requested (the eval uses it per prompt). Returns short strings; empty = nothing lost.
export function destructive(base, after, allow = {}) {
  const lost = [];
  const okCol = new Set(allow.cols || []);
  const okSlot = new Set(allow.slots || []);
  const okScreen = new Set(allow.screens || []);
  for (const n of base.needs || []) {
    const m = (after.needs || []).find((x) => x.slot === n.slot);
    if (!m) { if (!okSlot.has(n.slot)) lost.push(`table binding ${n.slot}`); continue; }
    for (const c of n.columns || []) if (!(m.columns || []).some((x) => x.key === c.key) && !okCol.has(`${n.slot}.${c.key}`)) lost.push(`column ${n.slot}.${c.key}`);
    // Access levels are read < write < delete (accessRank in spec.js). Less access than before is a downgrade.
    if (accessRank(m.access) < accessRank(n.access) && !allow.access) lost.push(`access ${n.slot} ${n.access}->${m.access}`);
  }
  const was = new Set(screensOf(after).map((s) => s.id));
  for (const s of screensOf(base)) if (!was.has(s.id) && !okScreen.has(s.id)) lost.push(`screen ${s.id}`);
  const now = refsOf(after);
  for (const r of refsOf(base)) if (!now.has(r) && !okCol.has(r) && !lost.some((l) => l.endsWith(r.split('.')[0] + '.' + r.split('.')[1]))) lost.push(`binding ${r} no longer used`);
  return lost;
}

// A block's identity for "is it still there": strict = type + slot + its main column or label; loose = type + slot.
// A block whose columns were adjusted still matches loosely, so only a block that is really gone is reported.
const mainOf = (b) => {
  if (!b || typeof b !== 'object') return '';
  const c = b.cols && typeof b.cols === 'object' ? b.cols.title : null;
  return String(b.y || b.col || c || b.label || b.title || '');
};
const strictSig = (b) => `${b.type}|${b.slot || ''}|${mainOf(b)}`;
const looseSig = (b) => `${b.type}|${b.slot || ''}`;

// Top-level blocks of each screen that were there before and are gone now (a block moved to another screen is not gone).
export function droppedBlocks(base, after) {
  const gone = [];
  const afterScreens = screensOf(after);
  const spare = (s) => (s.blocks || []).map((b) => ({ b, used: false }));
  const pool = new Map(afterScreens.map((s) => [s.id, spare(s)]));
  const anywhere = afterScreens.flatMap((s) => pool.get(s.id));
  for (const s of screensOf(base)) {
    const mine = pool.get(s.id) || [];
    const left = [];
    for (const b of s.blocks || []) { // exact matches first
      const hit = mine.find((x) => !x.used && strictSig(x.b) === strictSig(b));
      if (hit) hit.used = true; else left.push(b);
    }
    for (const b of left) { // then the same kind of block on that screen
      const hit = mine.find((x) => !x.used && looseSig(x.b) === looseSig(b));
      if (hit) { hit.used = true; continue; }
      const moved = anywhere.find((x) => !x.used && strictSig(x.b) === strictSig(b));
      if (moved) { moved.used = true; continue; }
      gone.push(`block ${s.id}: ${strictSig(b)}`);
    }
  }
  return gone;
}

// Hints (js/lint.js) are advice, never a reason to redo an edit.
export const lintNew = (base, spec) => { const b = new Set(lintSpec(base, { shapes: [] })); return lintSpec(spec, { shapes: [] }).filter((m) => !b.has(m) && !isHint(m)); };

// Problems with `after` as an edit of `before`; empty = fine to apply.
//   - the spec must pass validateSpec;  - no lint problems the previous spec did not have;
//   - nothing lost that was not asked for: a dropped table binding, column, screen, block, a column the blocks used to use,
//     or less access on a table. Skipped when the request asks to remove/delete/drop/rename/replace something (asksToRemove).
//   - with `tier` (0.18.0): no piece outside the model's toolkit tier that the app did not have (`keep`);
//   - no requirement error (js/lint.js lintRequirements) the previous spec did not have;
export function guardEdit(before, after, { allow = {}, request = '', tier = null, keep = [] } = {}) {
  if (!after || typeof after !== 'object') return ['no spec'];
  const errs = validateSpec(after, { tier, keep });
  if (errs.length) return [`invalid: ${errs[0]}`];
  const problems = lintNew(before, after).map((m) => `lint: ${m}`);
  const reqBefore = new Set(requirementErrors(before));
  problems.push(...requirementErrors(after).filter((m) => !reqBefore.has(m)).map((m) => `requirement: ${m}`));
  if (!asksToRemove(request)) {
    problems.push(...destructive(before, after, allow).map((m) => `lost ${m}`));
    problems.push(...droppedBlocks(before, after).map((m) => `lost ${m}`));
  }
  return problems;
}

// Free path, edits: should Haiku's answer be redone on Sonnet? `out` is the parsed answer ({spec, error}).
// No spec and no parse error means Haiku just answered a question: keep it.
export function needsFallback(out, before, request, { tier = null, keep = [] } = {}) {
  if (!out) return ['no answer'];
  if (out.error) return [out.error];
  if (!out.spec) return [];
  return guardEdit(before, out.spec, { request, tier, keep });
}
