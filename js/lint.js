// Soft quality checks on a spec that already validates. Returns plain-English
// problems; an empty list means nothing to improve. Used for the one repair pass.
import { screensOf, allBlocks } from './spec.js';

const MAX_BLOCKS = 6;

export function lintSpec(spec) {
  const out = [];
  if (!spec || !Array.isArray(spec.needs)) return out;
  const screens = screensOf(spec);
  const blocks = allBlocks(spec).map((x) => x.block);
  const multi = Array.isArray(spec.screens);
  const writes = spec.needs.some((n) => n.access === 'write');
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
  return out;
}
