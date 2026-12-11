// Toolkit v2 (OneBase 0.16.0): which installed app does a tile's `open: {"app": slot}` open? The slot is bound to one of the
// person's tables; the app to open is the one that fills that table (Review 1 item 10 in docs/toolkit-v2-implementation.md):
//   1. only apps other than the current one, and only ones that can write to the table (a read-only app doesn't own it);
//   2. exactly one such app: that one;
//   3. several: the one that created the table (its binding has `created: true`, set when an install made the table), when
//      that is exactly one app;
//   4. otherwise a short chooser of those apps, and the person picks.
// No such app (not installed any more, or only read-only users): { kind: "none" }, which the shell shows as a calm message.
// Pure: takes the installed interfaces ({ id, spec, bindings }).
import { canWrite } from './spec.js';

const bindsTable = (i, table, pred) => Object.values((i && i.bindings) || {}).some((b) => b && b.table === table && pred(b));

export function openAppChoice(ifaces, selfId, slot) {
  const list = Array.isArray(ifaces) ? ifaces : [];
  const self = list.find((i) => i && i.id === selfId);
  const mine = self && self.bindings && self.bindings[slot];
  if (!mine || typeof mine.table !== 'string') return { kind: 'none', table: null };
  const writers = list.filter((i) => i && i.id !== selfId && i.spec && bindsTable(i, mine.table, (b) => canWrite(b.access)));
  if (!writers.length) return { kind: 'none', table: mine.table };
  if (writers.length === 1) return { kind: 'open', id: writers[0].id, table: mine.table };
  const makers = writers.filter((i) => bindsTable(i, mine.table, (b) => b.created === true && canWrite(b.access)));
  if (makers.length === 1) return { kind: 'open', id: makers[0].id, table: mine.table };
  return { kind: 'choose', table: mine.table, options: writers.map((i) => ({ id: i.id, name: String((i.spec && i.spec.name) || 'App') })) };
}

// What the person reads when nothing opens.
export const noAppText = (tableLabel) => `No other app fills ${tableLabel ? `"${tableLabel}"` : 'this'} yet. Add one from the Marketplace, or build one in the chat.`;
