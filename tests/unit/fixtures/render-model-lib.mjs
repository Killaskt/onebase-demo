// Shared by make-render-model-golden.mjs (writes the fixture) and render-model.test.mjs (compares against it): the HTML
// of every screen of the three starter apps (js/starters.js) in a few view states, rendered against a fresh database with
// a pinned clock. The fixture was written from the code BEFORE render-model.js existed (RN-6 slice 1).
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../../js/db.js';
import { renderScreenParts } from '../../../js/render.js';
import { screensOf, screenNodes } from '../../../js/spec.js';
import { STARTERS } from '../../../js/starters.js';
import { installStarter, STARTER_NOW } from '../../fixtures/starter-scenarios.mjs';
import { withPinnedClock } from './render-golden-lib.mjs';

export async function freshDb() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}

// View states: the chosen filters of every filter and search block of the screen.
function viewStates(iface, screenId) {
  const nodes = screenNodes(iface.spec, screenId);
  const second = {}, text = {};
  for (const { ref, node } of nodes) {
    if (node.type === 'filter') second[ref] = Array.isArray(node.periods) && node.periods.length > 1 ? node.periods[1] : (node.col === 'category' ? 'Food' : undefined);
    if (node.type === 'search') text[ref] = 'lucky';
  }
  return { plain: {}, filtered: Object.fromEntries(Object.entries(second).filter(([, v]) => v)), searched: text };
}

// { "<starter>/<screen>/<empty|rows>/<view>/<main|hero|dock|tagged>": html }
export function renderStarters() {
  const out = {};
  for (const key of Object.keys(STARTERS)) {
    for (const [fill, rows] of [['empty', false], ['rows', true]]) {
      const iface = installStarter(db, key, { rows });
      for (const sc of screensOf(iface.spec)) {
        for (const [view, filters] of Object.entries(viewStates(iface, sc.id))) {
          const base = `${key}/${sc.id}/${fill}/${view}`;
          withPinnedClock(STARTER_NOW, () => {
            const p = renderScreenParts(iface, sc.id, { filters });
            out[`${base}/main`] = p.main; out[`${base}/hero`] = p.hero; out[`${base}/dock`] = p.dock;
            out[`${base}/tagged`] = renderScreenParts(iface, sc.id, { filters, tag: true }).main;
          });
        }
      }
    }
  }
  return out;
}
