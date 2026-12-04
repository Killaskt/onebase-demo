// Soft quality checks on a spec that already validates. Returns plain-English
// problems; an empty list means nothing to improve. Used for the one repair pass.
import { screensOf, allBlocks, canWrite } from './spec.js';

const MAX_BLOCKS = 6;

export function lintSpec(spec) {
  const out = [];
  if (!spec || !Array.isArray(spec.needs)) return out;
  const screens = screensOf(spec);
  const blocks = allBlocks(spec).map((x) => x.block);
  const multi = Array.isArray(spec.screens);
  const writes = spec.needs.some((n) => canWrite(n.access));
  const isPrimary = (b) => b && b.type === 'button' && b.style === 'primary';

  if (multi && writes && !(screens[0].blocks || []).some(isPrimary)) {
    out.push(`The home screen "${screens[0].id}" has no primary button. Add one for the main action (for example Start or Add).`);
  }
  if (multi && writes) {
    const history = screens.slice(1).some((s) => (s.blocks || []).some((b) => b.type === 'list' && !b.scope && (b.rule || (b.limit || 0) >= 20)));
    if (!history) out.push('There is no history screen. Add one with a list (rule:true, limit 50) so entries can be found again.');
  }
  const hasTime = spec.needs.some((n) => n.columns.some((c) => c.kind === 'date' || c.kind === 'datetime'));
  const hasNum = spec.needs.some((n) => n.columns.some((c) => c.kind === 'number'));
  if (multi && hasTime && hasNum && !blocks.some((b) => b.type === 'chart')) {
    out.push('There is a date and a number but no chart. Add a progress screen with a chart.');
  }
  for (const s of screens) {
    const bs = s.blocks || [];
    const prim = bs.filter(isPrimary).length;
    if (prim > 1) out.push(`Screen "${s.id}" has ${prim} primary buttons. Keep one; make the others secondary or link.`);
    if (bs.length > MAX_BLOCKS) out.push(`Screen "${s.id}" has ${bs.length} blocks. Keep it to ${MAX_BLOCKS} or fewer; move detail to another screen.`);
    bs.forEach((b, i) => {
      if (b.type === 'list' && !b.sort) out.push(`Screen "${s.id}", block ${i + 1}: the list has no sort.`);
    });
  }
  for (const n of spec.needs) {
    if (!n.flow) continue;
    if (!blocks.some((b) => b.type === 'button' && b.action === 'finish' && b.slot === n.slot)) {
      out.push(`Slot "${n.slot}" has a flow but no button with action "finish". Add a Finish button on the "${n.flow.screen}" screen.`);
    }
  }
  lintNavigation(spec, screens, out);
  lintFilters(spec, screens, out);
  return out;
}

const isHistoryList = (b) => b.type === 'list' && !b.scope && (b.rule || (b.limit || 0) >= 20);

// Three or more destinations reachable only through link buttons on home want a tab bar.
function lintNavigation(spec, screens, out) {
  if (!Array.isArray(spec.screens) || (spec.tabs || []).length) return;
  const homeId = screens[0].id;
  const viaLink = new Set();
  for (const b of screens[0].blocks || []) {
    if (b.type === 'button' && b.to && b.to !== 'back' && b.to !== homeId && b.style !== 'primary') viaLink.add(b.to);
  }
  const other = new Set();
  screens.forEach((s, i) => (s.blocks || []).forEach((b) => {
    if (b.type === 'form' && b.then) other.add(b.then);
    if (b.type === 'list' && b.open) other.add(b.open);
    if (b.type === 'button' && b.to && !(i === 0 && viaLink.has(b.to))) other.add(b.to);
  }));
  for (const n of spec.needs) if (n.flow && n.flow.screen) other.add(n.flow.screen);
  const only = [...viaLink].filter((id) => !other.has(id) && screens.some((s) => s.id === id));
  if (only.length >= 3) {
    out.push(`Home reaches ${only.length} screens (${only.join(', ')}) only through link buttons. Add "tabs" (2 to 5, the first is home, each with a label and an emoji icon) and remove those link buttons.`);
  }
}

const filterable = (spec, slot) => {
  const n = spec.needs.find((x) => x.slot === slot);
  return !!n && n.columns.some((c) => c.kind === 'text' || c.kind === 'date' || c.kind === 'datetime');
};

function lintFilters(spec, screens, out) {
  if (!Array.isArray(spec.screens)) return;
  const writable = new Set(spec.needs.filter((n) => canWrite(n.access)).map((n) => n.slot));
  screens.forEach((s, si) => {
    const bs = s.blocks || [];
    const filters = bs.filter((b) => b.type === 'filter');
    for (const f of filters) {
      if (!bs.some((b) => ['stats', 'chart', 'list'].includes(b.type) && b.slot === f.slot)) {
        out.push(`Screen "${s.id}" has a filter on "${f.slot}" but no stats, chart or list for that slot. Add one or remove the filter.`);
      }
    }
    bs.forEach((b, i) => {
      if (b.type !== 'list') return;
      if (si > 0 && isHistoryList(b) && filterable(spec, b.slot) && !filters.some((f) => f.slot === b.slot)) {
        out.push(`Screen "${s.id}", block ${i + 1}: the history list has no filter. Add a "filter" block for slot "${b.slot}" (a text column for chips, or a date column with periods).`);
      }
      if (writable.has(b.slot) && (b.scope || isHistoryList(b)) && !b.edit) {
        out.push(`Screen "${s.id}", block ${i + 1}: the list of "${b.slot}" has no "edit": true, so mistakes cannot be fixed. Add it.`);
      }
    });
  });
}
