// My Base (0.13.0): the Base tab, Explore your data, the table view and their sheets, as HTML. js/app.js owns the state,
// the actions and the render loop; this file only turns state plus what the database says into markup. Everything that
// comes from the database (table and column names, values, app names, gap texts) is untrusted text and goes through esc().
// The rules are in js/base.js, the queries in js/base-data.js. See docs/my-base.md.
import { esc } from './render.js';
import { getKey } from './agent.js';
import { listImports } from './import-store.js';
import { listGaps } from './gaps.js';
import { aiUsage, freeShareNow, showRefill } from './ai-usage.js';
import {
  tableLabel, usageLine, activityGrid, activityLine, backupAge, needsBackupNudge, nudgeText, hasRealData, freeUsage, refill,
  ownCost, maskKey, findLookalikes, lookalikeText, lockedColumn, linkWarning, lastAddedText, PERIODS, readableWhen, dateInputType,
} from './base.js';
import { tableStats, activityValues, tableRows, tableSummary, sortOptions, distinctValues, fieldStats, addedColumn, linkColumns, getEntry, tableInfo, tagColumns, tagValues, timeColumns } from './base-data.js';
import { parseTags } from './tags.js';
import { fmtTime, weekdayName, parseWeekday, WEEKDAY_NAMES } from './times.js';
import { tagsFieldHtml } from './tag-input.js';

// Where the last backup time is kept (this phone only, like the key; a backup file never holds it).
export const BACKUP_KEY = 'onebase.lastBackup';
// The rows a fresh OneBase starts with (js/seed.js: 12 games, 10 expenses). More than these counts as real data.
export const STARTER_ROWS = { games: 12, expenses: 10 };
export const KEY_HELP_URL = 'https://console.anthropic.com/settings/keys';

const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
const I = {
  db: svg('<ellipse cx="12" cy="6" rx="7" ry="2.8"/><path d="M5 6v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6"/><path d="M5 12v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-6"/>'),
  chev: svg('<path d="M9 5l7 7-7 7"/>', 'class="chev"'),
  back: svg('<path d="M15 5l-7 7 7 7"/>', 'class="sm"'),
  import: svg('<path d="M12 4v10M8 10.5l4 4 4-4"/><path d="M5 16v3h14v-3"/>'),
  restore: svg('<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/>'),
  key: svg('<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l3 3M14 9l2 2"/>'),
  puzzle: svg('<path d="M10 4h4v3a1.5 1.5 0 1 0 3 0V4h3v6h-3a1.5 1.5 0 1 0 0 3h3v7h-6v-3a1.5 1.5 0 1 0-3 0v3H4v-7h3a1.5 1.5 0 1 0 0-3H4V4h6z"/>'),
  palette: svg('<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  chat: svg('<path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4.5 3.5V17H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/>'),
  agent: svg('<path d="M20.61 7.17A9.9 5.3 -32 1 1 14.51 5.31"/><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/><circle cx="18.42" cy="5.35" r="1.8" fill="currentColor" stroke="none"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 'class="sm"'),
  info: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r="0.6" fill="currentColor"/>', 'class="sm"'),
  download: svg('<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19h14"/>', 'class="sm"'),
  search: svg('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>', 'class="sm"'),
};
export const BASE_ICONS = I;

const fmtCount = (n) => Number(n).toLocaleString('en-US');
const entries = (n) => `${fmtCount(n)} ${n === 1 ? 'entry' : 'entries'}`;
export function readLastBackup(ls) { try { return ls.getItem(BACKUP_KEY) || null; } catch { return null; } }

// A tappable settings-style row: icon, label, value, chevron.
const navRow = (act, icon, label, value = '', attrs = '') => `<button class="row item tap base-row" type="button" data-act="${act}" ${attrs}><span class="base-ico">${icon}</span><span class="item-main"><span class="item-title">${label}</span></span>${value ? `<span class="base-val">${value}</span>` : ''}${I.chev}</button>`;

// ---------- the Base tab ----------

// ui: { ls, now, dbBytes, fmtBytes, themePref, detail, version } from app.js.
export function baseScreen(ui) {
  const now = ui.now || new Date();
  return `<main class="scroll base">
    <h1 class="large-title">My Base</h1>
    <p class="lede">Your data, your AI, your settings. All on this phone.</p>
    ${databaseSection(ui, now)}
    ${aiSection(now)}
    <div class="sec-h"><h2 class="cap" id="base-reports">Reports</h2></div>
    <div class="card" role="group" aria-labelledby="base-reports">${navRow('base-gaps', I.puzzle, 'Things OneBase couldn\'t do yet', esc(String(listGaps().length)))}</div>
    <div class="sec-h"><h2 class="cap" id="base-settings">Settings</h2></div>
    <div class="card" role="group" aria-labelledby="base-settings">
      ${navRow('base-appearance', I.palette, 'Appearance', esc(ui.themeLabel || 'System'))}
      ${navRow('base-privacy', I.lock, 'Privacy')}
      ${navRow('base-feedback', I.chat, 'Send feedback')}
      ${navRow('base-agent', I.agent, 'Agent details', ui.detail === 'minimal' ? 'Minimal' : 'Detailed')}
    </div>
    <p class="hint center app-version"><span class="brand"></span> ${esc(ui.version)} · <span class="app-url"></span></p>
  </main>`;
}

function databaseSection(ui, now) {
  const stats = tableStats({ now });
  const counts = stats.map((t) => ({ table: t.table, n: t.n }));
  const total = counts.reduce((s, x) => s + x.n, 0);
  const shades = ['var(--ink)', 'var(--ink-2)', 'var(--ink-3)', 'var(--line-strong)', 'var(--line)'];
  const segs = total ? stats.filter((t) => t.n).map((t, k) => `<i style="flex:${t.n};background:${shades[Math.min(k, shades.length - 1)]}" title="${esc(tableLabel(t.table))}: ${esc(entries(t.n))}"></i>`).join('') : '<i style="flex:1;background:var(--line)"></i>';
  const grid = activityGrid(activityValues({ now, stats }), now);
  const cells = grid.cells.map((c) => `<i class="lv${c.level}" title="${esc(c.day)}: ${c.count}"></i>`).join('');
  const last = readLastBackup(ui.ls);
  const nudge = needsBackupNudge({ lastAt: last, now, realData: hasRealData(counts, STARTER_ROWS) })
    ? `<div class="base-nudge" role="note"><span>${esc(nudgeText({ lastAt: last, now }))}</span><button class="get" type="button" data-act="backup">Back up</button></div>` : '';
  let imports = 0;
  try { imports = listImports(1000).length; } catch { imports = 0; }
  return `<div class="sec-h"><h2 class="cap" id="base-db-h">Database</h2><span class="sec-links"><button class="sec-link" type="button" data-act="import-open">Import</button><button class="sec-link" type="button" data-act="backup">Back up</button></span></div>
    <section class="card base-db" aria-labelledby="base-db-h">
      <span class="db-top">${I.db}<b class="db-name">onebase.sqlite</b><span class="db-size">${esc(ui.fmtBytes(ui.dbBytes()))}</span></span>
      <span class="db-bar" aria-hidden="true">${segs}</span>
      <p class="base-usage">${esc(usageLine(counts))}</p>
      <div class="act-grid" role="img" aria-label="Entries added per day over the last 4 weeks: ${esc(activityLine(grid))}">${cells}</div>
      <p class="act-foot" aria-hidden="true"><span>4 weeks ago</span><span>Today · ${esc(activityLine(grid))}</span></p>
      ${nudge}
      <button class="btn primary wide base-explore" type="button" data-act="explore">Explore your data <span aria-hidden="true">→</span></button>
      <div class="base-rows">
        ${navRow('import-history', I.import, 'Import history', esc(`${imports} import${imports === 1 ? '' : 's'}`))}
        ${navRow('restore-open', I.restore, 'Restore', esc(backupAge(last, now)))}
      </div>
    </section>`;
}

function aiSection(now) {
  const key = getKey();
  const l = aiUsage(now);
  if (key) {
    return `<div class="sec-h"><h2 class="cap" id="base-ai-h">AI</h2></div>
    <section class="card base-ai own" aria-labelledby="base-ai-t">
      <div class="ai-head"><h3 id="base-ai-t">Your own key</h3><span class="badge ink">Own key</span></div>
      <p class="ai-big"><b class="mono">${esc(ownCost(l.own.usd))}</b> <span>used this month (estimate)</span></p>
      <p class="ai-note">Counted on this phone from each reply. Your Anthropic bill is the exact number.</p>
      <div class="ai-line"><span>AI calls this month</span><span class="item-value">${esc(fmtCount(l.own.calls))}</span></div>
      <div class="key-box"><span class="key-ico">${I.key}</span><span class="item-main"><span class="mono key-mask">${esc(maskKey(key))}</span><span class="item-sub">Saved on this phone only</span></span><button class="key-change" type="button" data-act="own-key" data-change="1" aria-label="Change key">Change</button></div>
      <button class="btn wide danger-link" type="button" data-act="key-clear">Remove key</button>
    </section>`;
  }
  const share = freeShareNow(now);
  const f = freeUsage(share);
  const r = refill(now, share && share.resets);
  return `<div class="sec-h"><h2 class="cap" id="base-ai-h">AI</h2></div>
    <section class="card base-ai free" aria-labelledby="base-ai-t">
      <div class="ai-head"><h3 id="base-ai-t">Free plan</h3><span class="badge ok">Free</span></div>
      ${f.none ? `<p class="ai-big none"><span>${esc(f.line)}</span></p>` : `<p class="ai-big"><b class="mono">${f.pct}%</b> <span>of this month's free AI used</span></p>`}
      <div class="meter ${f.pct >= 75 ? 'low' : ''}" role="progressbar" aria-label="This month's free AI used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${f.pct}"><i style="width:${f.pct}%"></i></div>
      <p class="ai-foot"><span class="ai-status">${esc(f.status)}</span><span>${esc(r.line)}</span></p>
      ${showRefill() ? '<button class="btn wide" type="button" data-act="tester-refill">Refill free AI (testing)</button>' : ''}<!-- TEMPORARY (remove before launch) -->
      <button class="ai-own" type="button" data-act="own-key"><span class="key-ico">${I.key}</span><span class="item-main"><span class="ai-own-t">Use your own key</span><span class="item-sub">No limits, any model. You pay Anthropic directly.</span></span>${I.chev}</button>
    </section>`;
}

// ---------- sheets ----------

export function ownKeySheet(s) {
  const title = s.change ? 'Change your key' : 'Use your own key';
  const point = (icon, h, p) => `<li><span class="pt-ico">${icon}</span><span><b>${h}</b><span>${p}</span></span></li>`;
  return `<div class="sheet-head"><div><h2 id="own-key-h">${title}</h2><p>Paste an Anthropic API key. It stays on this phone and is only sent to Anthropic.</p></div></div>
    <form class="own-key-form" data-form="own-key" novalidate>
      <label class="sr-only" for="own-key-input">Anthropic API key</label>
      <input id="own-key-input" class="own-key-input mono" name="ownkey" type="password" placeholder="sk-ant-…" autocomplete="off" autocapitalize="off" spellcheck="false" ${s.error ? 'aria-invalid="true" aria-describedby="own-key-err"' : ''}>
      ${s.error ? `<p class="error" id="own-key-err" role="alert">${esc(s.error)}</p>` : ''}
      <ul class="key-points">
        ${point(I.check, 'No daily limits', 'Build and change as much as you like.')}
        ${point(I.check, 'Pick any model', 'Haiku, Sonnet or Opus.')}
        ${point(I.info, 'You pay Anthropic', 'OneBase shows an estimate of what you\'ve used this month.')}
      </ul>
      <button class="btn primary wide" type="submit">Save key</button>
    </form>
    <a class="key-help" href="${KEY_HELP_URL}" target="_blank" rel="noopener noreferrer">Where do I get a key? ›</a>
    <button class="btn wide" type="button" data-act="close-sheet">Cancel</button>`;
}

export function restorePickSheet(ui) {
  const last = readLastBackup(ui.ls);
  return `<div class="sheet-head"><div><h2 id="restore-pick-h">Restore from a backup</h2><p>Pick a OneBase backup file (.sqlite). You'll see what's in it and confirm before anything on this phone changes.</p></div></div>
    <div class="card"><div class="row"><span class="item-main"><span class="item-title">Your last backup</span><span class="item-sub">${esc(backupAge(last, ui.now || new Date()))}</span></span></div></div>
    <p class="hint">Restoring replaces this phone's data. A safety copy of what's here now downloads first.</p>
    <button class="btn primary wide" type="button" data-act="restore-choose">Choose a backup file…</button>
    <input type="file" class="restore-input" data-change="restore-file" accept=".sqlite,.sqlite3,.db,application/vnd.sqlite3,application/x-sqlite3,application/octet-stream" hidden aria-label="Backup file">
    <button class="btn wide" type="button" data-act="close-sheet">Cancel</button>`;
}

// One settings sheet body. which: 'appearance' | 'privacy' | 'feedback' | 'agent' | 'gaps'. ui supplies the shared pieces.
export function settingsSheet(which, ui) {
  const done = '<button class="btn wide" type="button" data-act="close-sheet">Done</button>';
  if (which === 'appearance') return `<div class="sheet-head"><div><h2>Appearance</h2><p>How OneBase looks on this phone.</p></div></div><section class="block appearance">${ui.themeControl()}</section>${done}`;
  if (which === 'privacy') {
    return `<div class="sheet-head"><div><h2>Privacy</h2><p>Your data lives in one database on this phone. Nothing is uploaded unless you say so.</p></div></div>
      ${ui.storageCard()}
      <div class="card base-pad">${ui.aiConsentRow()}</div>
      <p class="hint">Your key, if you add one, is stored only on this phone, outside the database, so it is never in a backup. The AI gets your table and column names and what you type. Rows only when you allow a read in the agent chat with your own key.</p>
      ${done}`;
  }
  if (which === 'feedback') {
    return `<div class="sheet-head"><div><h2>Send feedback</h2><p>Tell us what went wrong, or what you wish it did.</p></div></div>
      <button class="btn primary wide" type="button" data-act="feedback">Write feedback…</button>
      ${ui.feedbackCard()}
      ${done}`;
  }
  if (which === 'agent') {
    const cur = ui.detail === 'minimal' ? 'minimal' : 'detailed';
    const opt = (val, label, sub) => `<button class="row item tap agent-detail-opt" type="button" role="radio" aria-checked="${cur === val}" data-act="base-detail" data-val="${val}"><span class="item-main"><span class="item-title">${label}</span><span class="item-sub">${sub}</span></span>${cur === val ? I.check : ''}</button>`;
    return `<div class="sheet-head"><div><h2>Agent details</h2><p>How much the agent chat shows after it works. The same setting as ⋯ in the chat.</p></div></div>
      <div class="card" role="radiogroup" aria-label="Agent details">${opt('detailed', 'Detailed', 'What it did, what changed and the build card')}${opt('minimal', 'Minimal', '“Worked for 4s”, the reply and Undo')}</div>
      ${done}`;
  }
  if (which === 'gaps') {
    const gaps = listGaps();
    const list = gaps.slice(0, 50).map((g) => `<div class="row item"><span class="item-main"><span class="item-title wrap">${esc(g.text)}</span><span class="item-sub">${esc(g.iface || '')}${g.at ? ` · ${esc(String(g.at).slice(0, 10))}` : ''}</span></span></div>`).join('');
    return `<div class="sheet-head"><div><h2>Things OneBase couldn't do yet</h2><p>Requests the agent had to turn down or work around. Kept on this phone only.</p></div></div>
      ${list ? `<div class="card">${list}</div><div class="sheet-actions"><button class="btn" type="button" data-act="gaps-clear">Clear</button><button class="btn primary" type="button" data-act="gaps-copy">Copy list</button></div>` : '<p class="hint center">Nothing yet. When the agent can\'t do something you ask, it is listed here.</p>'}
      ${done}`;
  }
  return done;
}

// ---------- Explore your data ----------

export function exploreScreen({ now = new Date(), icons = new Map() } = {}) {
  const stats = tableStats({ now });
  const look = findLookalikes(stats.map((t) => ({ name: t.table, columns: t.columns })));
  const row = (t) => {
    const dup = lookalikeText(look.get(t.table));
    const kb = t.bytes < 1024 ? `${t.bytes} B` : `${Math.max(1, Math.round(t.bytes / 1024))} KB`;
    const icon = t.apps.length && icons.get(t.apps[0]) ? `<span class="ex-ico emoji">${esc(icons.get(t.apps[0]))}</span>` : `<span class="ex-ico">${I.db}</span>`;
    return `<button class="row item tap ex-row" type="button" data-act="table-open" data-table="${esc(t.table)}">${icon}
      <span class="item-main"><span class="item-title">${esc(tableLabel(t.table))}</span><span class="item-sub">${esc(entries(t.n))}${t.apps.length ? ` · ${esc(t.apps.join(', '))}` : ''}</span>${dup ? `<span class="dup-flag">${esc(dup)}</span>` : ''}</span>
      <span class="ex-meta"><span class="ex-size">about ${esc(kb)}</span><span>${esc(t.addedCol ? lastAddedText(t.lastDay, now) : 'no dates')}</span></span>${I.chev}</button>`;
  };
  const used = stats.filter((t) => t.apps.length);
  const free = stats.filter((t) => !t.apps.length);
  return `<main class="scroll base explore">
    <button class="back-link" type="button" data-act="base-back">${I.back}My Base</button>
    <h1 class="large-title">Explore</h1>
    <p class="lede">Every table is yours, even if no app uses it.</p>
    ${used.length ? `<h2 class="cap ex-h">Used by your apps</h2><div class="card">${used.map(row).join('')}</div>` : ''}
    ${free.length ? `<h2 class="cap ex-h">Not used by any app</h2><div class="card">${free.map(row).join('')}</div>` : ''}
    ${stats.length ? '' : '<p class="hint center">No tables yet. Build an app or import a file to start one.</p>'}
    <p class="hint center">Removing an app never deletes its data.</p>
  </main>`;
}

// ---------- one table ----------

// The label, sub line and value of one entry in the list, from its columns.
function entryParts(row, info, links, addedCol, tagCols = new Set(), tw = new Map()) {
  const data = info.filter((c) => !lockedColumn(c) && !links.has(c.name) && !tagCols.has(c.name) && !tw.has(c.name));
  const text = data.find((c) => c.kind === 'text' && row[c.name] != null && row[c.name] !== '');
  const numCol = data.find((c) => c.kind === 'number');
  const title = text ? String(row[text.name]) : `Entry ${row.__rid}`;
  const sub = [];
  if (addedCol && row[addedCol] != null) sub.push(readableWhen(row[addedCol]));
  for (const c of info) {
    if (sub.length >= 3) break;
    if (lockedColumn(c) || tagCols.has(c.name) || c.name === addedCol || (text && c.name === text.name) || (numCol && c.name === numCol.name)) continue;
    const v = row[c.name];
    if (v == null || v === '') continue;
    sub.push(`${c.name.replace(/_/g, ' ')} ${tw.get(c.name) === 'weekday' ? weekdayName(v, false) : tw.get(c.name) === 'time' ? fmtTime(v) : readableWhen(v)}`);
  }
  // Tags (0.14.0) show as chips under the entry, not as their stored JSON.
  const tags = [...tagCols].flatMap((c) => parseTags(row[c]));
  return { title, sub: sub.join(' · '), value: numCol && row[numCol.name] != null ? String(row[numCol.name]) : '', tags };
}

// v: { id: table, tab: 'entries'|'fields', q, sort, period, filter: { col, value } }.
export function tableScreen(v, { now = new Date() } = {}) {
  const table = v.id;
  const stats = tableStats({ now }).find((t) => t.table === table);
  if (!stats) return `<main class="scroll base"><button class="back-link" type="button" data-act="explore">${I.back}Explore</button><h1 class="large-title">Not found</h1><p class="lede">That table is no longer in your database.</p></main>`;
  const tabs = `<div class="seg tv-tabs" role="tablist" aria-label="Show">${[['entries', 'Entries'], ['fields', 'Fields']].map(([id, label]) => `<button class="seg-btn ${v.tab === id ? 'on' : ''}" type="button" role="tab" id="tv-tab-${id}" aria-selected="${v.tab === id}" aria-controls="tv-panel" data-act="table-tab" data-tab="${id}">${label}</button>`).join('')}</div>`;
  const head = `<button class="back-link" type="button" data-act="explore">${I.back}Explore</button>
    <div class="tv-head"><h1 class="large-title">${esc(tableLabel(table))}</h1>${tabs}</div>
    <p class="lede">${esc(entries(stats.n))}${stats.apps.length ? ` · used by ${esc(stats.apps.join(', '))}` : ' · not used by any app'}</p>`;
  const body = v.tab === 'fields' ? fieldsPanel(table) : entriesPanel(v, now);
  return `<main class="scroll base table-view">${head}<div id="tv-panel" role="tabpanel" aria-labelledby="tv-tab-${v.tab === 'fields' ? 'fields' : 'entries'}">${body}</div></main>`;
}

function entriesPanel(v, now) {
  const table = v.id;
  const info = tableInfo(table);
  const links = linkColumns(table);
  const tagCols = tagColumns(table);
  const tw = timeColumns(table);
  const added = addedColumn(info);
  const state = { q: v.q, sort: v.sort, period: v.period, filter: v.filter };
  const r = tableRows(table, state, { now });
  const tiles = tableSummary(table, state, { now });
  const opt = (val, label, cur) => `<option value="${esc(val)}" ${cur === val ? 'selected' : ''}>${esc(label)}</option>`;
  const period = added ? `<label class="chip-select"><span class="sr-only">Period</span><select data-change="tv-period">${PERIODS.map(([id, label]) => opt(id, label, v.period || 'all')).join('')}</select></label>` : '';
  // A field filter for the first text column with a handful of values.
  let field = '';
  for (const c of info) {
    if (lockedColumn(c) || c.kind !== 'text' || links.has(c.name) || tagCols.has(c.name) || tw.has(c.name)) continue;
    const vals = distinctValues(table, c.name);
    if (!vals || vals.length < 2) continue;
    const cur = v.filter && v.filter.col === c.name ? String(v.filter.value) : '\u0000all';
    const name = c.name.replace(/_/g, ' ');
    field = `<label class="chip-select"><span class="sr-only">Filter by ${esc(name)}</span><select data-change="tv-filter" data-col="${esc(c.name)}">${opt('\u0000all', `Any ${name}`, cur)}${vals.map((x) => opt(x, x === '' ? '(empty)' : x, cur)).join('')}</select></label>`;
    break;
  }
  const sorts = sortOptions(info, links);
  const sort = `<label class="chip-select"><span class="sr-only">Sort</span><select data-change="tv-sort">${sorts.map((o) => opt(o.id, o.label, v.sort || 'newest')).join('')}</select></label>`;
  const list = r.rows.map((row) => {
    const p = entryParts(row, info, links, added, tagCols, tw);
    return `<button class="row item tap entry-row" type="button" data-act="entry-open" data-rid="${esc(String(row.__rid))}"><span class="item-main"><span class="item-title">${esc(p.title)}</span>${p.sub ? `<span class="item-sub">${esc(p.sub)}</span>` : ''}${p.tags.length ? `<span class="tk-badges tv-tags">${p.tags.map((t) => `<span class="tk-badge">${esc(t)}</span>`).join('')}</span>` : ''}</span>${p.value ? `<span class="item-value">${esc(p.value)}</span>` : ''}</button>`;
  }).join('');
  const shown = r.rows.length < r.matching ? `${fmtCount(r.rows.length)} of ${fmtCount(r.matching)} shown` : `${fmtCount(r.matching)} shown`;
  const sortLabel = (sorts.find((o) => o.id === (v.sort || 'newest')) || sorts[0]).label;
  return `<div class="searchbox tv-search">${I.search}<label class="sr-only" for="tv-q">Search ${esc(tableLabel(table))}</label><input id="tv-q" class="search-input" type="search" data-input="tv-search" placeholder="Search ${esc(tableLabel(table).toLowerCase())}" value="${esc(v.q || '')}" autocomplete="off" enterkeyhint="search"></div>
    <div class="chips tv-filters" role="group" aria-label="Filter and sort">${period}${field}${sort}</div>
    <div class="tv-tiles">${tiles.map((t) => `<div class="tv-tile"><span class="tv-tile-l">${esc(t.label)}${t.of ? `<small>${esc(t.of)}</small>` : ''}</span><span class="tv-tile-v">${esc(String(t.value))}</span></div>`).join('')}</div>
    <p class="cap tv-count"><span>${esc(sortLabel)}</span><span role="status">${esc(shown)}</span></p>
    ${list ? `<div class="card tv-list">${list}</div><p class="hint center">Tap an entry to see all of it.</p>` : `<p class="hint center tv-empty">${v.q || (v.period && v.period !== 'all') || v.filter ? 'Nothing matches. Try another search or filter.' : 'No entries yet.'}</p>`}
    <div class="sheet-actions tv-actions"><button class="btn" type="button" data-act="table-csv">${I.download}Export CSV</button><button class="btn primary" type="button" data-act="table-ask">${I.agent}Ask about this</button></div>`;
}

const KIND_WORD = { number: 'Number', text: 'Text', date: 'Date', datetime: 'Date and time', boolean: 'Yes or no', tags: 'Tags', time: 'Time of day', weekday: 'Weekday' };
function fieldsPanel(table) {
  const rows = fieldStats(table).map((f) => `<div class="row item"><span class="item-main"><span class="item-title">${esc(f.name.replace(/_/g, ' '))}</span>
      <span class="item-sub">${f.locked ? 'Entry number · set by OneBase, can\'t be changed' : `${esc(f.links ? `Links to ${tableLabel(f.links)}` : KIND_WORD[f.kind] || 'Text')} · filled in ${esc(fmtCount(f.filled))} of ${esc(fmtCount(f.total))}`}</span></span></div>`).join('');
  return `<div class="card">${rows}</div><p class="hint center">Fields are the columns of this table. Apps add them; they never disappear when an app is removed.</p>`;
}

// ---------- one entry: edit and delete ----------

// s: { kind: 'entry', table, rid, values, confirm, links, error }
export function entrySheet(s) {
  const row = getEntry(s.table, s.rid);
  if (!row) return '<div class="sheet-head"><div><h2>Entry not found</h2><p>It was removed already.</p></div></div><button class="btn wide" type="button" data-act="close-sheet">Close</button>';
  const label = tableLabel(s.table);
  if (s.confirm) {
    const warn = linkWarning(s.links);
    return `<div class="sheet-head"><div><h2 id="entry-h">Delete this entry?</h2><p>It is removed from <b>${esc(label)}</b>. You can undo for a few seconds.</p></div></div>
      ${warn ? `<p class="base-warn" role="alert">${esc(warn)}</p>` : ''}
      ${s.error ? `<p class="error" role="alert">${esc(s.error)}</p>` : ''}
      <div class="sheet-actions"><button class="btn" type="button" data-act="entry-keep">Keep it</button><button class="btn danger" type="button" data-act="entry-delete-go">Delete</button></div>`;
  }
  const info = tableInfo(s.table);
  const links = linkColumns(s.table);
  const tagCols = tagColumns(s.table);
  const tw = timeColumns(s.table);
  const field = (c) => {
    const id = `ef-${c.name}`;
    const name = c.name.replace(/_/g, ' ');
    if (tagCols.has(c.name) && !lockedColumn(c)) {
      // Tags edit as chips (0.14.0). The hidden value is the JSON the column stores; data-orig lets Save skip it when untouched.
      const stored = row[c.name] == null ? '' : String(row[c.name]);
      const cur = s.values && c.name in s.values ? s.values[c.name] : stored;
      const used = tagValues(s.table, c.name);
      return tagsFieldHtml({ key: c.name, label: name }, parseTags(cur), used, id).replace('data-tags-value>', `data-tags-value data-orig="${esc(stored)}">`);
    }
    if (lockedColumn(c)) return `<div class="row field ro"><span class="field-label">${esc(name)}</span><span class="ro-val"><b>${esc(String(row[c.name] ?? row.__rid))}</b> · can't be changed</span></div>`;
    const stored = row[c.name] == null ? '' : String(row[c.name]);
    const v = s.values && c.name in s.values ? s.values[c.name] : stored;
    // 0.15.0: a time of day edits in the phone's time picker, a weekday in a list (Monday first); both keep their stored shape.
    if (tw.get(c.name) === 'time') return `<label class="row field" for="${esc(id)}"><span class="field-label">${esc(name)}</span><input id="${esc(id)}" name="${esc(c.name)}" type="time" value="${esc(fmtTime(v))}" data-orig="${esc(stored)}" autocomplete="off"></label>`;
    if (tw.get(c.name) === 'weekday') { const cur = parseWeekday(v); return `<label class="row field" for="${esc(id)}"><span class="field-label">${esc(name)}</span><select id="${esc(id)}" name="${esc(c.name)}" data-orig="${esc(stored)}"><option value=""${cur === null ? ' selected' : ''}></option>${WEEKDAY_NAMES.map((d, i) => `<option value="${i + 1}"${cur === i + 1 ? ' selected' : ''}>${d}</option>`).join('')}</select></label>`; }
    // Dates edit in the phone's own date / date-and-time picker when that keeps the stored shape; a value with a time zone
    // stays text. Either way the readable form ("9 Dec, 18:05") sits under the field name. data-orig lets Save skip fields nobody touched (stored as they were).
    const type = c.kind === 'number' || links.has(c.name) ? 'text' : dateInputType(stored, c.kind);
    const shown = readableWhen(stored);
    const hint = links.has(c.name) ? `links to ${tableLabel(links.get(c.name))}` : shown !== stored ? shown : ''; // "9 Dec, 18:05"
    const mode = c.kind === 'number' || links.has(c.name) ? ' inputmode="decimal"' : '';
    const step = type === 'datetime-local' && /T\d{2}:\d{2}:\d{2}/.test(stored) ? ' step="1"' : '';
    return `<label class="row field" for="${esc(id)}"><span class="field-label">${esc(name)}${hint ? `<small>${esc(hint)}</small>` : ''}</span><input id="${esc(id)}" name="${esc(c.name)}" type="${type}"${mode}${step} value="${esc(v)}" data-orig="${esc(stored)}" autocomplete="off"></label>`;
  };
  return `<div class="sheet-head"><div><h2 id="entry-h">Edit entry</h2><p>Saved to <b>${esc(label)}</b>. Leave a field empty to clear it. Every change can be undone.</p></div></div>
    <form class="card form" id="entry-form" data-form="entry">${info.map(field).join('')}</form>
    ${s.error ? `<p class="error" role="alert">${esc(s.error)}</p>` : ''}
    <div class="sheet-actions"><button class="btn" type="button" data-act="close-sheet">Cancel</button><button class="btn primary" type="submit" form="entry-form">Save</button></div>
    <button class="btn wide danger-link" type="button" data-act="entry-delete">Delete…</button>`;
}

// The question "Ask about this" puts in the chat box for a table.
export function askAbout(table, apps = []) {
  const label = tableLabel(table).toLowerCase();
  return apps.length ? `In ${apps[0]}, what stands out in my ${label} entries?` : `What stands out in my ${label} entries?`;
}
