import {
  openFromStore, loadSql, claimWriter, setWritable, isWritable, onSaveState, getSaveState, retrySave, whenSaved,
  query, batch, run, userTables, columns, rowCount, schemaSummary, createTable, addColumns, exportBytes, validIdent, qi,
  NotOwnerError, ExistsError, inspectSqlite, replaceWith,
} from './db.js';
import { createWriterLock } from './lock.js';
import { VERSION } from './version.js';
import { saveDraft, listDrafts, getDraft, deleteDraft, markInstalled, relTime } from './drafts.js';
import { recordGaps, listGaps, clearGaps, gapsAsText } from './gaps.js';
import { saveFeedback, listFeedback, deleteFeedback, pendingCount, isConfigured as feedbackConfigured, syncFeedback, feedbackAsText, MAX_IMAGES, inboxConsent, hasInboxConsent, setInboxConsent } from './feedback.js';
import { seed, isSeeded, ensureMeta, META_SQL, CATALOG } from './seed.js';
import { validateSpec, openProblem, candidates, matchTable, reconcile, accessLabel, accessLine, canWrite, homeScreenId, screenById, blockAt, kindsFit, tabsOf, rowSlotsOf, nodeAt, whenHolds, DATE_KINDS } from './spec.js';
import { renderScreen, renderScreenParts, liftedAction, submitForm, describeRule, esc, fmtDate, startFlow, finishFlow, activeFlow, editFields, updateRow, switchRow, editFieldRow, filterPeriods, runNodeAction, toggleRowCol, stepRowCol, moveRow, shareListText, saveCalculator, calcResultsHtml } from './render.js';
import { timerView } from './timers.js';
import { normalizeLook, lookStyle, lookClasses, lookTokens, tileColors, validateLook, lookEquals, swatchColor, HUE_STEPS, LOOK_DEFAULT, LOOK_MOODS, LOOK_SURFACES, LOOK_SHAPES, LOOK_DENSITIES, STARTER_LOOKS } from './look.js';
import { deleteImpact, deleteRows, restoreRows, deleteSummary } from './rows.js';
import { diffSpecs } from './specdiff.js';
import { getKey, setKey, askModel, serverAvailable, MODELS, getModel, setModel, scriptedNew, scriptedEdit, scriptedSuggestions, SCRIPTED_NEW } from './agent.js';
import { availableTools, toolDefinition, previewTool, executeTool, undoAction, logAction, setLogStatus, interfaceSummary, toolsEnabled, setToolsEnabled, forgetToolsSwitch, isThirdParty, ensureOriginColumn, ORIGIN_COLUMN_SQL, splitName, toolsOf, WRITE_OPS, MAX_TOOLS_PER_TURN } from './tools.js';
import { ensureAiConsent, setConsentAsker, hasAiConsent, setAiConsent, AI_CONSENT_COPY } from './ai-consent.js';
import { previewCompare, runCompare } from './insight.js';
import { runChat, builtinTools, summaryText, scriptedChat, SCRIPTED_CHAT, NO_KEY_LINE } from './chat.js';
import { parseSource, inferColumns, guessMapping, validateMapping, setColumn, fillDateFormats, targetKey, localeDateFormat, describeForBuilder, DATE_FORMATS, DATE_FORMAT_LABEL, MAX_BYTES, sizeMessage } from './import.js';
import { importTargets, findSavedMapping, runImport, listImports, previewUndo, undoImport, ensureImportTables, recordImportAi, importStats, importCosts } from './import-store.js';
import { buildMapRequest, askMapping, importAiPath, sampleRows, SAMPLE_ROWS, estimateMapCost } from './import-ai.js';
import { costUsd, needsCostConfirm, formatCost } from './ai-prices.js';
import { wireAgentFab, FAB_DECOR } from './agent-fab.js';
import './share-core.js'; // sets globalThis.OneBaseShare (the same file the service worker loads)
import { preparePhoto, buildPhotoRequest, askPhoto, estimatePhotoCost, tableToParsed } from './import-photo.js';
import { chatPath, FREE_TRANSPORT, FREE_CHAT_LINE, OWN_KEY_LINE, freeBuiltinTools, freeToolDefinition, freeSummary, isFreeTool } from './free-chat.js';

const $app = document.getElementById('app');
wireAgentFab($app);
const clone = (o) => JSON.parse(JSON.stringify(o));
const rowsText = (n) => `${n} row${n === 1 ? '' : 's'}`;
// block: a full-screen state that replaces the app (loading, read error, other tab).
const state = { drafts: {}, plans: new Set(), tab: 'home', view: null, sheet: null, toast: null, block: { kind: 'loading' }, storage: { supported: false, persisted: null } };

// ---------- interface store (bookkeeping tables in the same database) ----------

function loadInterfaces() {
  return query('SELECT * FROM _ob_interfaces ORDER BY position').map((r) => ({
    id: r.id, spec: JSON.parse(r.spec), bindings: JSON.parse(r.bindings), chat: JSON.parse(r.chat), source: r.source, origin: r.origin || null,
  }));
}
const getIface = (id) => loadInterfaces().find((i) => i.id === id);

function installInterface(spec, bindings, chat, source) {
  const id = `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const pos = (query('SELECT MAX(position) AS p FROM _ob_interfaces')[0].p || 0) + 1;
  ensureOriginColumn();
  // Every app in the Marketplace tab is a built-in catalog app; apps the person makes are 'built'. Nothing installs
  // third-party apps yet; when something does, it passes 'third-party'.
  const origin = source && CATALOG_KEYS.has(source) ? 'built-in' : 'built';
  batch((exec) => {
    exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source, origin) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, JSON.stringify(spec), JSON.stringify(bindings), JSON.stringify(chat || []), pos, source || null, origin]);
    exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', [id, JSON.stringify(spec), 'Installed', new Date().toISOString()]);
  });
  return id;
}
function saveSpec(id, spec, note) {
  batch((exec) => {
    exec('UPDATE _ob_interfaces SET spec = ? WHERE id = ?', [JSON.stringify(spec), id]);
    exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', [id, JSON.stringify(spec), note, new Date().toISOString()]);
  });
}
const saveBindings = (id, b) => run('UPDATE _ob_interfaces SET bindings = ? WHERE id = ?', [JSON.stringify(b), id]);
const saveChat = (id, chat) => run('UPDATE _ob_interfaces SET chat = ? WHERE id = ?', [JSON.stringify(chat), id]);
const versions = (id) => query('SELECT * FROM _ob_versions WHERE iface = ? ORDER BY id', [id]);

function undoLast(id) {
  const vs = versions(id);
  if (vs.length < 2) return null;
  const last = vs[vs.length - 1];
  const prev = vs[vs.length - 2];
  batch((exec) => {
    exec('DELETE FROM _ob_versions WHERE id = ?', [last.id]);
    exec('UPDATE _ob_interfaces SET spec = ? WHERE id = ?', [prev.spec, id]);
  });
  return { note: last.note, now: vs.length - 1 };
}
function uninstall(id) {
  batch((exec) => {
    exec('DELETE FROM _ob_interfaces WHERE id = ?', [id]);
    exec('DELETE FROM _ob_versions WHERE iface = ?', [id]);
  });
  forgetToolsSwitch(id);
}

// ---------- icons ----------

const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const ICON = {
  home: svg('<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>'),
  market: svg('<path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>'),
  data: svg('<ellipse cx="12" cy="6" rx="7" ry="2.8"/><path d="M5 6v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6"/><path d="M5 12v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-6"/>'),
  key: svg('<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l3 3M14 9l2 2"/>'),
  chat: svg('<path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4.5 3.5V17H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  more: svg('<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  palette: svg('<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/>'),
  chev: svg('<path d="M9 5l7 7-7 7"/>', 'class="chev"'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  // "Orbit" (UI Designer, picked by Shaz Dec 7): a solid core with a satellite on an open tilted orbit.
  agent: svg('<path d="M20.61 7.17A9.9 5.3 -32 1 1 14.51 5.31"/><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/><circle cx="18.42" cy="5.35" r="1.8" fill="currentColor" stroke="none"/>', 'aria-hidden="true"'),
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="2.4"/><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15"/>'),
  edit: svg('<path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1z"/>'),
  retry: svg('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>'),
  send: svg('<path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/>', 'stroke-width="2.4"'),
  stop: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/></svg>',
  down: svg('<path d="M12 5v14M5.5 12.5L12 19l6.5-6.5"/>', 'stroke-width="2.2"'),
  phone: svg('<rect x="7" y="3" width="10" height="18" rx="2.4"/><path d="M11 18h2"/>', 'class="sm"'),
  shield: svg('<path d="M12 3l7 3v5c0 4.4-3 8.3-7 9.5C8 19.3 5 15.4 5 11V6l7-3z"/><path d="M9 12l2 2 4-4"/>', 'class="sm"'),
  history: svg('<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/><path d="M12 8v4l3 2"/>'),
  link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  homeLine: svg('<path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5"/>'),
  trash: svg('<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/>'),
  import: svg('<path d="M12 4v10M8 10.5l4 4 4-4"/><path d="M5 16v3h14v-3"/>'),
  minus: svg('<path d="M5 12h14"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 'class="sm"'),
};

// ---------- screens ----------

function topbar() {
  const online = navigator.onLine !== false;
  return `<header class="topbar">
    <span class="brand-lockup"><span class="brand-mark" aria-hidden="true"></span><span class="brand" role="img" aria-label="OneBase"></span></span>
    <span class="topbar-actions"><span class="pill" title="Your database is stored in this browser on this device">${ICON.phone}On this device${online ? '' : ' · offline'}</span><button class="icon-btn" data-act="feedback" aria-label="Send feedback">${ICON.chat}</button><button class="icon-btn" data-act="key" aria-label="API key">${ICON.key}</button></span>
  </header>${saveBanner()}`;
}

function saveBanner() {
  const s = getSaveState();
  if (s.status !== 'error') return '';
  const e = s.error || {};
  const why = e.name === 'QuotaExceededError' ? 'This device is out of storage space for OneBase.'
    : e.message ? e.message : 'The browser refused the write.';
  return `<div class="banner danger" role="alert"><span><b>Your last change wasn't saved.</b> ${esc(why)} It is still on screen; retry to save it.</span>
    <button class="btn small" data-act="retry-save">Retry</button></div>`;
}

// ---------- blocking screens ----------

function blockScreen() {
  const b = state.block;
  if (b.kind === 'loading') return '<div class="boot">OneBase</div>';
  if (b.kind === 'read-error') {
    return `<div class="blocker" role="alertdialog" aria-labelledby="blk-h">
      <div class="blocker-ico">${ICON.data}</div>
      <h2 id="blk-h">Couldn't open your data</h2>
      <p>${esc(b.message)}</p>
      <p class="dim">Nothing was changed or replaced. Your saved database is left exactly as it was.</p>
      <button class="btn primary wide" data-act="retry-open" ${b.busy ? 'disabled' : ''}>${b.busy ? 'Trying…' : 'Try again'}</button>
    </div>`;
  }
  if (b.kind === 'exists') {
    return `<div class="blocker" role="alertdialog" aria-labelledby="blk-h">
      <h2 id="blk-h">Saved data found</h2>
      <p>OneBase found saved data while it was starting fresh. Nothing was overwritten.</p>
      <button class="btn primary wide" data-act="reload">Reload</button>
    </div>`;
  }
  if (b.kind === 'other-tab') {
    return `<div class="blocker" role="alertdialog" aria-labelledby="blk-h">
      <div class="blocker-ico">${ICON.lock}</div>
      <h2 id="blk-h">OneBase is open in another tab</h2>
      <p>${b.lost ? 'Another tab or window took over. Your data is safe there, and this tab has stopped saving so it can\'t overwrite it.' : 'Only one tab can change your data at a time, so nothing gets overwritten.'}</p>
      <button class="btn primary wide" data-act="take-over">Use OneBase here instead</button>
      <p class="dim">The other tab will stop saving. This tab opens as soon as the other one closes, too.</p>
    </div>`;
  }
  return '';
}

// The floating nav: a glass pill of tabs plus the detached round agent button, in one row that
// floats over the bottom of the screen (position, safe area and content clearance in styles.css).
// The pill holds the app tabs on root screens, or the interface's own spec tabs inside one; with no
// tabs only the button shows. The button is hidden while any sheet or the drawer is open.
const MAX_PILL_TABS = 5; // the spec validator caps tabs at 5; never draw more even if one slips through
function floatingNav(pill = '') {
  const hide = state.sheet ? ' hidden' : '';
  return `<div class="fnav ${pill ? 'has-pill' : 'no-pill'}">${pill}<button class="agent-fab" data-act="agent-chat" aria-label="Agent chat" aria-haspopup="dialog"${hide}>${ICON.agent}${FAB_DECOR}</button></div>`;
}
function tabbar() {
  const tab = (id, label, icon) => `<button class="tab ${state.tab === id ? 'on' : ''}" data-act="tab" data-tab="${id}" ${state.tab === id ? 'aria-current="page"' : ''}>${icon}<span class="tab-label">${label}</span></button>`;
  return floatingNav(`<nav class="tabbar fpill" aria-label="Main">${tab('home', 'Home', ICON.home)}${tab('market', 'Marketplace', ICON.market)}${tab('data', 'My Data', ICON.data)}</nav>`);
}

// Ledger: the interface's icon sits on a neutral tile (the spec's colour isn't used; amber is reserved for live).
const appIcon = (spec, cls = '') => `<span class="app-icon ${cls}" aria-hidden="true">${esc(spec.icon || '◻️')}</span>`;

function dbSummary() {
  const tables = userTables();
  const rows = tables.reduce((n, t) => n + rowCount(t), 0);
  return `${tables.length} table${tables.length === 1 ? '' : 's'} · ${rowsText(rows)}`;
}

// Database size from SQLite's own page count (no export, so nothing is serialised to measure it).
function dbBytes() {
  try {
    const pc = query('PRAGMA page_count')[0];
    const ps = query('PRAGMA page_size')[0];
    return Number(Object.values(pc)[0]) * Number(Object.values(ps)[0]);
  } catch { return null; }
}
function fmtBytes(n) {
  if (!Number.isFinite(n)) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
const fmtCount = (n) => Number(n).toLocaleString('en-US');

const greeting = (d = new Date()) => (d.getHours() < 12 ? 'Good morning' : d.getHours() < 18 ? 'Good afternoon' : 'Good evening');

// The tables an interface is bound to, shown as mono tags: one database, swappable interfaces.
const boundTables = (i) => [...new Set(Object.values(i.bindings || {}).map((b) => b && b.table).filter(Boolean))];
const tableTags = (i) => boundTables(i).map((t) => `<span class="tag">${esc(t)}</span>`).join('');

function liveFlow(i) {
  try { return activeFlow(i); } catch (e) { console.error(e); return null; }
}
const fmtMinutes = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

// Home tile (S2 M3): icon, name, the tables it is bound to, and one small number: the rows in its first table.
// An app with a look gets a soft tint of its hue; the rest keep the neutral tile from styles.css.
function tileCount(i) {
  const t = boundTables(i)[0];
  if (!t) return '';
  try { const n = rowCount(t); return `<span class="tile-stat"><span class="tile-val">${esc(fmtCount(n))}</span><span class="tile-cap">${n === 1 ? 'row' : 'rows'}</span></span>`; } catch { return ''; }
}
function ifaceCard(i, scheme) {
  const live = !!liveFlow(i);
  const c = !openProblem(i.spec) ? tileColors(i.spec.look, scheme) : null;
  const style = c ? ` style="--tile-bg:${c.bg};--tile-ink:${c.ink};--tile-ink2:${c.ink2}"` : '';
  return `<button class="tile iface-card${c ? ' tinted' : ''}" data-act="open" data-id="${i.id}"${style}>
      <span class="tile-top"><span class="iface-ico ${live ? 'live' : ''}" aria-hidden="true">${esc(i.spec.icon || '◻️')}</span>${tileCount(i)}</span>
      <span class="tile-name">${esc(i.spec.name)}</span>
      <span class="tags">${tableTags(i)}</span>${live ? '<span class="sr-only"> (in progress)</span>' : ''}
    </button>`;
}

function dbCard() {
  const tables = userTables().map((t) => ({ t, n: rowCount(t) })).sort((a, b) => b.n - a.n);
  const total = tables.reduce((n, x) => n + x.n, 0);
  const bytes = fmtBytes(dbBytes());
  const shades = ['var(--ink)', 'var(--ink-2)', 'var(--ink-3)', 'var(--line-strong)', 'var(--line)'];
  const segs = total ? tables.map((x, k) => `<i style="flex:${x.n};background:${shades[Math.min(k, shades.length - 1)]}"></i>`).join('') : '<i style="flex:1;background:var(--line)"></i>';
  const rows = tables.slice(0, 6).map((x) => `<span><span class="mono-name">${esc(x.t)}</span> ${esc(fmtCount(x.n))}</span>`).join('');
  return `<button class="card db-card" data-act="tab" data-tab="data">
      <span class="db-top">${ICON.data}<b class="db-name">onebase.sqlite</b><span class="db-size">${esc(bytes)}</span></span>
      <span class="db-bar" aria-hidden="true">${segs}</span>
      <span class="db-rows">${rows || '<span>No tables yet</span>'}</span>
      <span class="db-foot">${ICON.shield}Saved on this device · works offline · stays when interfaces go</span>
    </button>`;
}

// While a workout (or any flow) is open, Home offers to resume it. Amber means live now.
function homeResume(list) {
  for (const i of list) {
    const f = liveFlow(i);
    if (!f) continue;
    return `<button class="resume-bar" data-act="home-resume" data-id="${i.id}" data-to="${esc(f.screen)}">
      <span class="live-dot" aria-hidden="true"></span>
      <span class="resume-text"><b>${esc(i.spec.name)} in progress</b><span class="mono">${esc(fmtMinutes(f.minutes))}</span></span>
      <span class="resume-go">Resume</span>
    </button>`;
  }
  return '';
}

function homeScreen() {
  const list = loadInterfaces();
  const t = THEME();
  const scheme = t && t.resolved ? t.resolved() : 'light';
  const tiles = list.map((i) => ifaceCard(i, scheme)).join('');
  const resume = homeResume(list);
  const online = navigator.onLine !== false;
  return `<main class="scroll home ${resume ? 'has-bar' : ''}">
    ${installPrompt()}
    <p class="cap date-cap">${esc(dateCap())}</p>
    <h1 class="large-title">${greeting()}</h1>
    <section class="slab" aria-label="Your interfaces">
      <div class="grid iface-grid">${tiles}</div>
      <button class="tile iface-card new slot" data-act="new"><span class="slot-plus" aria-hidden="true">${ICON.plus}</span><span class="tile-name">New interface</span></button>
      ${list.length ? '' : '<p class="slab-empty">No interfaces installed. Your data is still in My Data.</p>'}
      <div class="slab-foot"><span class="slab-count">${list.length} interface${list.length === 1 ? '' : 's'}${list.length ? '<small>Hold a tile for options</small>' : ''}</span><span class="slab-dev"><i class="dev-dot" aria-hidden="true"></i>On this device${online ? '' : ' · offline'}</span></div>
    </section>
    ${recentChats(list)}
    <div class="sec-h"><h2 class="cap">Your database</h2><span class="sec-links"><button class="sec-link" data-act="import-open">Import</button><button class="sec-link" data-act="export">Export</button></span></div>
    ${dbCard()}
    <p class="hint center app-version"><span class="brand"></span> ${esc(VERSION)} · <span class="app-url"></span></p>
  </main>${resume}`;
}

function draftStatus(d, ifaces) {
  const inst = d.installed_as && ifaces.find((i) => i.id === d.installed_as);
  if (inst) return `Installed as ${inst.spec.name}`;
  return d.spec ? 'App ready to install' : 'No app yet';
}
const draftSub = (d, ifaces) => `${draftStatus(d, ifaces)} · ${relTime(d.updated_at)}`;

function recentChats(ifaces) {
  const all = listDrafts();
  if (!all.length) return '';
  const rows = all.slice(0, 5).map((d) => `<button class="row item tap" data-act="draft-open" data-id="${esc(d.id)}"><span class="item-main"><span class="item-title">${esc(d.title)}</span><span class="item-sub">${esc(draftSub(d, ifaces))}</span></span>${ICON.chev}</button>`).join('');
  return `<section class="recent" aria-label="Recent chats"><h2 class="recent-h cap">Recent chats</h2>
    <div class="card">${rows}<button class="row item tap" data-act="drafts-all"><span class="item-main"><span class="item-title see-all">See all${all.length > 5 ? ` (${all.length})` : ''}</span></span>${ICON.chev}</button></div></section>`;
}

function draftsSheet(s) {
  // A chat being deleted is hidden at once, so a re-render while the delete saves can't show it again.
  const all = listDrafts().filter((d) => d.id !== s.deleting);
  const ifaces = loadInterfaces();
  const rows = all.map((d) => s.confirm === d.id
    ? `<div class="row item"><span class="item-main"><span class="item-title">Delete this chat?</span><span class="item-sub">${esc(d.title)}. An installed app is not removed.</span></span><button class="get" data-act="draft-del-no">Keep</button><button class="get danger-text" data-act="draft-del-yes" data-id="${esc(d.id)}">Delete</button></div>`
    : `<div class="row item split"><button class="item-open" data-act="draft-open" data-id="${esc(d.id)}"><span class="item-main"><span class="item-title">${esc(d.title)}</span><span class="item-sub">${esc(draftSub(d, ifaces))}</span></span>${ICON.chev}</button><button class="item-edit danger-text" data-act="draft-del" data-id="${esc(d.id)}" aria-label="Delete chat ${esc(d.title)}">${ICON.close}</button></div>`).join('');
  return `<div class="sheet-head"><div><h2>All chats</h2><p>Conversations with the agent, kept on this device. Tap one to pick it up where you left off.</p></div></div>
    ${rows ? `<div class="card">${rows}</div>` : '<p class="hint center">No saved chats.</p>'}
    <button class="btn wide" data-act="close-sheet">Done</button>`;
}

// Saves the open New interface chat. Only the writer tab saves, and only once something was typed.
function persistDraft(v) {
  if (!v || v.type !== 'new' || v.deleted || !isWritable() || state.block) return;
  Promise.resolve(saveDraft({ id: v.id, chat: v.chat, spec: v.draft })).catch((e) => console.error(e));
}
const newDraftId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
// Chats whose request is still running keep their view here, so leaving and coming back finds it.
const liveDrafts = new Map();
function viewFromDraft(d) {
  const live = liveDrafts.get(d.id);
  if (live) return live;
  const chat = d.chat;
  const last = chat[chat.length - 1];
  // The app was closed before the reply arrived: offer Try again.
  if (last && last.role === 'user') chat.push({ role: 'agent', text: 'I was interrupted before I could reply. Try again?', error: true });
  const inst = d.installed_as && getIface(d.installed_as);
  return { type: 'new', id: d.id, chat, draft: d.spec, busy: false, installedId: inst ? inst.id : null };
}

// iOS Safari keeps a Home Screen web app's storage separate from Safari's, and
// Safari may clear site data after 7 days without a visit. So on iOS, in Safari,
// ask people to install first and keep their data in the installed app.
const A2HS_KEY = 'onebase.a2hsDismissed';
function isIosSafari() {
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
}
function showInstallPrompt() {
  if (!isIosSafari() || isStandalone()) return false;
  try { return localStorage.getItem(A2HS_KEY) !== '1'; } catch { return true; }
}
const SHARE_ICON = svg('<path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5v9h14v-9h-1"/>', 'class="inline"');
function installPrompt() {
  if (!showInstallPrompt()) return '';
  return `<div class="card a2hs" role="note" aria-labelledby="a2hs-h">
    <button class="close" data-act="a2hs-dismiss" aria-label="Dismiss">×</button>
    <b id="a2hs-h">Add OneBase to your Home Screen first</b>
    <p>Tap ${SHARE_ICON} <b>Share</b>, then <b>Add to Home Screen</b>, and open OneBase from there.</p>
    <p class="dim">On iPhone the Home Screen app keeps its own data, separate from Safari, and Safari can clear website data you haven't opened for a week. Anything you add here in Safari stays in Safari.</p>
  </div>`;
}

function needsLine(spec) {
  return spec.needs.map((n) => `${n.access === 'write' ? 'Reads & writes' : 'Reads'} ${n.columns.map((c) => c.kind).join(' + ')}`).join('; ');
}

function marketScreen() {
  const installed = new Set(loadInterfaces().map((i) => i.source).filter(Boolean));
  const rows = CATALOG.map((c) => {
    const s = c.spec || c.placeholder;
    const btn = !c.spec ? '<span class="get soon">Soon</span>'
      : installed.has(c.key) ? '<span class="get done">Installed</span>'
      : `<button class="get" data-act="get" data-key="${c.key}">Get</button>`;
    return `<div class="row market-row">${appIcon(s)}
      <span class="item-main"><span class="item-title">${esc(s.name)}</span><span class="item-sub">${esc(s.description)}</span>
      ${c.spec ? `<span class="item-needs">${c.generated ? 'Built by the agent from one short prompt · ' : ''}${esc(needsLine(c.spec))}</span>` : ''}
      ${c.run ? `<span class="item-needs item-run">Test run ${esc(c.run.date)} · v${esc(c.run.version)} · prompt: “${esc(String((c.chat && c.chat[0] && c.chat[0].text) || '').slice(0, 90))}${((c.chat && c.chat[0] && c.chat[0].text) || '').length > 90 ? '…' : ''}”</span>` : ''}</span>${btn}</div>`;
  }).join('');
  return `<main class="scroll">
    <h1 class="large-title">Marketplace</h1>
    <p class="lede">Interfaces are small. Installing one never moves your data.</p>
    <div class="card">${rows}</div>
  </main>`;
}

function dataScreen() {
  const ifaces = loadInterfaces();
  const tables = userTables().map((t) => {
    const cols = columns(t);
    const rows = query(`SELECT * FROM ${qi(t)} ORDER BY rowid DESC LIMIT 100`);
    const users = ifaces.filter((i) => Object.values(i.bindings).some((b) => b.table === t)).map((i) => i.spec.name);
    const head = `<tr><th>id</th>${cols.map((c) => `<th>${esc(c.name)}<small>${esc(c.kind)}</small></th>`).join('')}</tr>`;
    const body = rows.map((r) => `<tr><td class="dim">${esc(r.id)}</td>${cols.map((c) => `<td>${esc(r[c.name] ?? '')}</td>`).join('')}</tr>`).join('');
    return `<section class="block">
      <div class="table-head"><h3 class="table-name">${esc(t)}</h3><span class="count">${rowsText(rowCount(t))}</span></div>
      <p class="used-by">${users.length ? `Used by ${esc(users.join(', '))}` : 'Not used by any interface right now'}</p>
      <div class="card table-wrap"><table class="grid-table"><thead>${head}</thead><tbody>${body || `<tr><td colspan="${cols.length + 1}" class="dim">No rows yet</td></tr>`}</tbody></table></div>
    </section>`;
  }).join('');
  return `<main class="scroll">
    <h1 class="large-title">My Data</h1>
    <p class="lede">The raw tables in your SQLite database. They belong to you, not to any interface.</p>
    ${storageCard()}
    ${appearanceCard()}
    <button class="btn wide" data-act="export">Export database</button>
    <button class="btn wide" data-act="import-open">Import data…</button>
    <button class="btn wide" data-act="import-history">Import history</button>
    <label class="btn wide file-btn">Restore from a .sqlite file…<input type="file" data-change="restore-file" hidden></label>
    <p class="hint center">Restore replaces everything on this device. A backup of your current data downloads first.</p>
    ${feedbackCard()}
    ${tables}
    ${gapsCard()}
    <p class="hint center app-version"><span class="brand"></span> ${esc(VERSION)} · <span class="app-url"></span></p>
  </main>`;
}

function gapsCard() {
  const gaps = listGaps();
  if (!gaps.length) return '';
  return `<section class="block">
    <div class="table-head"><h3 class="table-name">Things OneBase couldn't do yet</h3><span class="count">${gaps.length}</span></div>
    <p class="used-by">Requests the agent had to turn down or work around. Kept on this device only.</p>
    <div class="card">${gaps.slice(0, 50).map((g) => `<div class="row item"><span class="item-main"><span class="item-title">${esc(g.text)}</span><span class="item-sub">${esc(g.iface || '')}${g.at ? ` · ${esc(fmtDate(String(g.at).slice(0, 10)))}` : ''}</span></span></div>`).join('')}</div>
    <div class="sheet-actions"><button class="btn" data-act="gaps-clear">Clear</button><button class="btn primary" data-act="gaps-copy">Copy list</button></div>
  </section>`;
}

function storageCard() {
  const st = state.storage;
  let status, detail, ask = false;
  if (!st.supported) { status = 'Not reported'; detail = 'This browser doesn\'t say whether it may clear site data. Export a backup now and then.'; }
  else if (st.persisted) { status = 'Persistent'; detail = 'The browser has agreed not to clear your database to free up space.'; }
  else { status = 'Best effort'; detail = 'The browser may clear your database if the device runs low on space. Installing the app helps.'; ask = true; }
  return `<div class="card storage-card">
    <div class="row"><span class="item-main"><span class="item-title">Storage</span><span class="item-sub">${esc(detail)}</span></span>
    <span class="badge ${st.persisted ? 'ok' : 'read'}">${esc(status)}</span></div>
    ${ask ? '<button class="btn small wide-in" data-act="persist-ask">Ask the browser to keep it</button>' : ''}
  </div>`;
}

// ---------- appearance (Light / Dark / System) ----------
// js/theme.js (loaded in <head>) owns the choice and applies it before first paint.
const THEME = () => globalThis.OneBaseTheme || null;
const THEME_LABELS = [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']];
function themeControl() {
  const t = THEME();
  const cur = t ? t.pref() : 'system';
  return `<div class="seg theme-seg" role="radiogroup" aria-label="Appearance">${THEME_LABELS.map(([p, label]) => `<button class="seg-btn ${cur === p ? 'on' : ''}" role="radio" aria-checked="${cur === p}" data-act="theme" data-pref="${p}">${label}</button>`).join('')}</div>
    <p class="hint theme-hint">Follows the system, or set Light or Dark by hand.</p>
    ${glassSwitch()}`;
}
// "Reduce glass": draws the floating nav solid, without blur. Off by default. iOS Safari has no
// prefers-reduced-transparency, so this switch is the way to ask for it (and the kill switch if blur janks).
function glassSwitch() {
  const t = THEME();
  const off = !!(t && t.glass && t.glass() === 'off');
  return `<button class="glass-row" role="switch" aria-checked="${off}" data-act="glass"><span class="glass-label"><span>Reduce glass</span><span class="hint">Solid nav bar, no blur</span></span><span class="switch ${off ? 'on' : ''}" aria-hidden="true"><i></i></span></button>`;
}
function appearanceCard() {
  return `<section class="block appearance" aria-labelledby="appearance-h"><h3 class="block-title" id="appearance-h">Appearance</h3>${themeControl()}</section>`;
}

function privacyNote() {
  return `<p class="privacy">${ICON.lock}<span>The builder sees your table and column names and what you type here. It never sees your rows. ${getKey() ? 'Live model.' : 'No API key set: scripted examples.'}</span></p>`;
}

const WELCOME = 'Describe the interface you want. I\'ll write a spec for it, then you choose which of your tables it can use.';

function msgActions(m, i, chat) {
  const v = state.view;
  const lastUser = chat.map((x) => x.role).lastIndexOf('user');
  const btn = (act, icon, label, text = '') => `<button class="act" type="button" data-act="${act}" data-i="${i}" data-keepfocus aria-label="${label}">${icon}${text ? `<span>${text}</span>` : ''}</button>`;
  const copy = btn('copy', ICON.copy, 'Copy message');
  if (m.role === 'user') return `<div class="msg-actions">${i === lastUser && !v.busy ? btn('edit-last', ICON.edit, 'Edit message', 'Edit') : ''}${copy}</div>`;
  const retry = m.error && i === chat.length - 1 && !v.busy ? btn('retry', ICON.retry, 'Try again', 'Try again') : '';
  return `<div class="msg-actions">${copy}${retry}</div>`;
}

const STAGES = {
  thinking: 'Thinking\u2026', planning: 'Planning your app\u2026', writing: 'Writing a reply\u2026',
  building: 'Designing screens\u2026', checking: 'Checking quality\u2026', fixing: 'Fixing a few things\u2026', rechecking: 'Double-checking this change\u2026',
};
const statusLine = (v) => `<div class="msg them"><div class="status" role="status"><i class="dot" aria-hidden="true"></i><span class="label">${esc(STAGES[v.stage] || STAGES.thinking)}</span></div></div>`;
// Update the label in place: a full render would drop the composer's focus.
function setStage(v, stage) {
  if (v.stage === stage) return;
  v.stage = stage;
  const el = $app.querySelector('.status .label');
  if (el && state.view === v && v.busy) el.textContent = STAGES[stage] || STAGES.thinking;
}

function planBlock(m, i) {
  if (!m.brief) return '';
  const key = `${chatId()}:${i}`;
  return `<details class="plan" data-plan="${esc(key)}" ${state.plans.has(key) ? 'open' : ''}><summary>How I thought about this</summary><div class="plan-body">${esc(m.brief)}</div></details>`;
}

// Lines of what an agent edit changed, with Undo on the most recent applied change only.
function changesCard(m, i, chat, cur) {
  if (!m.changes || !m.changes.length) return '';
  const latest = chat.reduce((acc, x, k) => (x.changes && x.changes.length ? k : acc), -1);
  const active = cur != null && i === latest && m.version === cur && cur > 1;
  return `<div class="changes"><div class="changes-head"><b>What changed</b>${active ? '<button class="link" type="button" data-act="undo" data-keepfocus>Undo</button>' : `<span>Version ${esc(String(m.version || ''))}</span>`}</div>
    <ul>${m.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>${m.model ? `<p class="changes-model">${esc(m.redone ? `Redone with ${m.model} after a check` : `Made with ${m.model}`)}</p>` : ''}</div>`;
}

function nextChips(m, i, chat) {
  if (state.view.busy || i !== chat.length - 1 || m.role !== 'agent' || !(m.suggestions || []).length) return '';
  return `<div class="next-chips">${m.suggestions.map((c) => `<button class="chip" type="button" data-act="chip" data-text="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
}

function bubbles(chat, cur) {
  return chat.map((m, i) => `<div class="msg ${m.role === 'user' ? 'me' : 'them'}"><div class="bubble">${esc(m.text)}${m.tag ? `<span class="tag">${esc(m.tag)}</span>` : ''}</div>
    ${msgActions(m, i, chat)}${m.role === 'agent' ? planBlock(m, i) + changesCard(m, i, chat, cur) : ''}${m.draft ? draftCard(state.view) : ''}${nextChips(m, i, chat)}</div>`).join('') +
    (state.view.stopped && !state.view.busy ? '<p class="stopped">Stopped.</p>' : '');
}

function draftCard(v) {
  const spec = v.draft;
  if (!spec) return '';
  const inst = v.installedId ? getIface(v.installedId) : null;
  const action = inst ? `<button class="btn primary wide" data-act="open" data-id="${esc(inst.id)}">Open ${esc(inst.spec.name)}</button>`
    : '<button class="btn primary wide" data-act="draft-bind">Choose data & install</button>';
  return `<div class="card draft">
    <div class="row">${appIcon(spec)}<span class="item-main"><span class="item-title">${esc(spec.name)}</span><span class="item-sub">${esc(spec.description || '')}</span><span class="item-needs">${esc(needsLine(spec))}</span></span></div>
    ${action}
  </div>`;
}

// Which model the next message uses. With your own key: any of MODELS, for everything. Free building: Sonnet builds new
// apps, Haiku makes changes, and Sonnet re-checks a change that looks wrong (see askModel in agent.js).
function modelPicker() {
  if (!getKey()) {
    return serverAvailable() ? '<p class="model-pick">Free: Sonnet builds new apps; Haiku makes changes (Sonnet re-checks if one looks off). Add your key to pick any model.</p>' : '';
  }
  const cur = getModel();
  return `<label class="model-pick"><span>Model</span><select data-change="model" aria-label="Model for the next message">${MODELS.map((m) => `<option value="${esc(m.id)}" ${m.id === cur ? 'selected' : ''}>${esc(m.label)} (${esc(m.note)})</option>`).join('')}</select></label>`;
}

// A touch screen (coarse pointer): the return key adds a new line and the Send button sends.
const coarsePointer = () => { try { return matchMedia('(pointer: coarse)').matches; } catch { return false; } };
function composer(id, chips, placeholder, busy, opts = {}) {
  const draft = state.drafts[id] || '';
  return `<div class="composer-wrap">
    <button class="to-latest" type="button" data-act="to-latest" data-keepfocus aria-label="Scroll to latest" hidden>${ICON.down}</button>
    ${chips.length ? `<div class="chips">${chips.map((c) => `<button class="chip" data-act="chip" data-text="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
    ${opts.picker === false ? '' : modelPicker()}
    <form class="composer" data-form="chat" data-chat="${esc(id)}">
      <div class="field"><textarea name="msg" rows="1" placeholder="${esc(placeholder)}" autocomplete="off" autocapitalize="sentences"${coarsePointer() ? '' : ' enterkeyhint="send"'}>${esc(draft)}</textarea>
      <button class="clear" type="button" data-act="clear-draft" data-keepfocus aria-label="Clear message" ${draft ? '' : 'hidden'}>${ICON.close}</button></div>
      ${busy ? `<button class="send stop" type="button" data-act="stop" data-keepfocus aria-label="Stop">${ICON.stop}</button>`
        : `<button class="send" type="submit" data-keepfocus aria-label="Send" ${draft.trim() ? '' : 'disabled'}>${ICON.send}</button>`}
    </form>
  </div>`;
}

const STARTERS = [
  { icon: '\u{1F3CB}\uFE0F', title: 'Workout log', prompt: 'Log my workouts: sessions with exercises, sets, reps and weight, plus progress charts', quick: 'Build me a workout tracker' },
  { icon: '\u{1FAB4}', title: 'Plant care', prompt: 'Keep track of my plants and when each one was last watered or fed' },
  { icon: '\u{1F4B8}', title: 'Spending', prompt: 'Track what I spend and show where my money goes each month', quick: 'Where is my money going each month?' },
  { icon: '\u2705', title: 'Habit tracker', prompt: 'Check off my daily habits and show my streaks' },
  { icon: '\u{1F4DA}', title: 'Reading list', prompt: 'A reading list with books I want to read, am reading and have finished, with ratings' },
  { icon: '\u23F1\uFE0F', title: 'Study timer', prompt: 'Time my study sessions by subject and chart minutes per week' },
];
const startersHtml = () => {
  const live = !!getKey();
  const cards = STARTERS.map((s, i) => ({ s, i })).filter(({ s }) => live || s.quick);
  return `<div class="starters" role="group" aria-label="Ideas to start from">${cards.map(({ s, i }) => `<button class="starter" type="button" data-act="starter" data-i="${i}"><span class="starter-icon" aria-hidden="true">${s.icon}</span><b>${esc(s.title)}</b><span>${esc(s.prompt)}</span></button>`).join('')}</div>`;
};

function newScreen() {
  const v = state.view;
  return `<div class="navbar"><button class="nav-back" data-act="back">${ICON.back}Home</button><span class="nav-title">New interface</span><span class="nav-spacer"></span></div>
  <main class="scroll chat">
    ${privacyNote()}
    <div class="msg them"><div class="bubble">${esc(WELCOME)}</div><div class="msg-actions"><button class="act" type="button" data-act="copy" data-i="w" data-keepfocus aria-label="Copy message">${ICON.copy}</button></div></div>
    ${v.chat.length ? '' : startersHtml()}
    ${bubbles(v.chat)}${v.busy ? statusLine(v) : ''}
  </main>
  ${composer('new', v.draft || getKey() ? [] : SCRIPTED_NEW.map((s) => s.prompt).filter((p) => v.chat.length || !STARTERS.some((x) => x.quick === p)), 'Describe an interface…', v.busy)}`;
}

// The open interface's screen stack, reset to home when its top screen no longer exists
// (after an agent edit, undo or restore).
// Stack entries are "screenId" or "screenId:rowId" (a detail screen opened for a row).
const parseEntry = (e) => {
  const m = /^([A-Za-z_][A-Za-z0-9_]*)(?::(\d+))?$/.exec(String(e));
  return m ? { id: m[1], row: m[2] === undefined ? null : Number(m[2]) } : null;
};
function screenStack(iface) {
  const v = state.view;
  const ok = (e) => { const p = parseEntry(e); return !!p && !!screenById(iface.spec, p.id); };
  if (!Array.isArray(v.stack) || !v.stack.length || !v.stack.every(ok)) v.stack = [homeScreenId(iface.spec)];
  return v.stack;
}
const topOf = (stack) => parseEntry(stack[stack.length - 1]);

// Slim bar shown while a flow of this interface is open and the user is elsewhere.
function activeBar(iface, top) {
  let f = null;
  try { f = activeFlow(iface); } catch (e) { console.error(e); }
  if (!f || f.screen === top.id) return { html: '', on: false };
  const dur = f.minutes >= 60 ? `${Math.floor(f.minutes / 60)} h ${f.minutes % 60} min` : `${f.minutes} min`;
  return { on: true, html: `<button class="active-bar" data-act="resume-flow" data-to="${esc(f.screen)}"><span class="active-dot"></span><span class="active-text">${esc(iface.spec.name)} · ${esc(dur)}</span><span class="active-go">Resume${ICON.chev}</span></button>` };
}

// "WED 2 DEC · WEEK 49": the date above an interface's title (ISO week, weeks start Monday).
function dateCap(d = new Date()) {
  const day = d.toLocaleDateString('en-GB', { weekday: 'short' });
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow);
  const week = Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
  return `${day} ${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })} · Week ${week}`;
}

// Shown instead of an installed interface this build can't run: it needs a newer OneBase, or its spec
// fails validation. Nothing is rendered from the spec and nothing is ever re-saved.
function newerScreen(iface, problem) {
  const min = iface.spec && iface.spec.minVersion;
  const detail = problem.kind === 'newer' && min ? `Needs OneBase ${min} or newer. This is ${VERSION}.` : `This is OneBase ${VERSION}.`;
  const name = iface.spec && typeof iface.spec.name === 'string' ? iface.spec.name : 'This interface';
  return `${saveBanner()}<main class="scroll iface-scroll"><div class="blocker newer" role="alert">
      <div class="blocker-ico" aria-hidden="true">${ICON.history}</div>
      <h2>${esc(name)}</h2>
      <p>This interface needs a newer OneBase. Close and reopen the app to update.</p>
      <p class="dim mono">${esc(detail)}</p>
      <button class="btn" data-act="back">Back to Home</button>
    </div></main>`;
}

function ifaceScreen() {
  const v = state.view;
  const iface = getIface(v.id);
  if (!iface) { state.view = null; return homeScreen() + tabbar(); }
  const problem = openProblem(iface.spec);
  if (problem) return newerScreen(iface, problem) + floatingNav();
  const stack = screenStack(iface);
  const top = topOf(stack);
  const screen = screenById(iface.spec, top.id);
  // On the screen of an open flow (a workout in progress) the header shows it is live, in amber.
  const live = liveFlow(iface);
  const onFlow = live && live.screen === top.id;
  const liveTag = onFlow ? `<span class="flow-live" title="In progress"><span class="live-dot" aria-hidden="true"></span><span class="mono">${esc(fmtMinutes(live.minutes))}</span></span>` : '';
  // App look (S2): layout B. The root screen's header takes the app colour and the screen's first primary button.
  const look = normalizeLook(effectiveLook(iface));
  let lift = '';
  let skip = null;
  if (look && stack.length === 1) {
    // The screen's one primary button, wherever it is. With two or more, none is lifted (no guessing which is main).
    const found = (screen.blocks || []).map((b, i) => [i, liftedAction(b)]).filter(([, h]) => h);
    if (found.length === 1) { lift = found[0][1]; skip = new Set([`${screen.id}.${found[0][0]}`]); }
  }
  const head = stack.length > 1
    ? `<div class="screen-head"><button class="nav-back" data-act="go" data-to="back" aria-label="Back">${ICON.back}</button><span class="screen-title">${esc(screen.title)}</span>${liveTag}</div>`
    : `<div class="iface-head${look ? ' look-head' : ''}"><p class="cap date-cap">${esc(dateCap())}</p><h1 class="large-title">${esc(screen.title)}</h1>${liveTag}${lift}</div>`;
  const tabs = ifaceTabs(iface, top, stack);
  const bar = activeBar(iface, top);
  const parts = renderScreenParts(iface, top.id, { ruleOpen: v.ruleOpen, row: top.row, filters: v.filters, calc: calcFor(v.id), tag: true, skip });
  const dock = parts.dock ? `<div class="dock">${parts.dock}</div>` : '';
  const body = look ? `<div class="look-body">${parts.main}</div>` : parts.main;
  const html = `${saveBanner()}<main class="scroll iface-scroll ${look ? lookClasses(look) : ''} ${bar.on ? 'has-bar' : ''} ${tabs ? 'has-tabs' : ''} ${dock ? 'has-dock' : ''}">${head}${body}</main>${dock}${bar.html}${floatingNav(tabs)}${edgeTab()}`;
  return html;
}

// The look an app is drawn with right now: the saved one, or the pending one while the App look sheet is open
// (that is how the sheet previews live; nothing is saved until Save).
function effectiveLook(iface) {
  const s = state.sheet;
  if (s && s.kind === 'look' && s.id === iface.id) return s.plain ? null : s.look;
  return iface.spec.look;
}

// The open app's look goes on #app itself (its CSS variables), so the screen, the floating nav, the edge tab and the
// app's sheets all draw in it. Home, Data and the new-app screen keep the plain OneBase look. The browser bar
// (theme-color) follows the app's header colour while it is open.
function applyLook() {
  const v = state.view;
  const iface = v && v.type === 'iface' && !state.block ? getIface(v.id) : null;
  const look = iface && !openProblem(iface.spec) ? normalizeLook(effectiveLook(iface)) : null;
  const t = THEME();
  const scheme = t && t.resolved ? t.resolved() : 'light';
  const style = look ? lookStyle(look, scheme) : '';
  if ($app.getAttribute('style') !== (style || null)) { if (style) $app.setAttribute('style', style); else $app.removeAttribute('style'); }
  if (style) $app.dataset.look = '1'; else delete $app.dataset.look;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', look ? lookTokens(look, scheme).head : (t && t.BAR ? t.BAR[scheme] : meta.getAttribute('content')));
}

// The interface's own tabs, drawn in the floating pill: only on a tab screen at the root of the stack.
function ifaceTabs(iface, top, stack) {
  const tabs = tabsOf(iface.spec).slice(0, MAX_PILL_TABS);
  if (!tabs.length || stack.length !== 1 || top.row !== null || !tabs.some((t) => t.screen === top.id)) return '';
  return `<nav class="iface-tabs fpill" aria-label="${esc(iface.spec.name)} tabs">${tabs.map((t) => `<button class="iface-tab ${t.screen === top.id ? 'on' : ''}" data-act="iface-tab" data-screen="${esc(t.screen)}" ${t.screen === top.id ? 'aria-current="page"' : ''}><span class="iface-tab-ico" aria-hidden="true">${esc(t.icon || '●')}</span><span class="iface-tab-label">${esc(t.label)}</span></button>`).join('')}</nav>`;
}

// The only OneBase control inside an interface. Pulses once, the first time it is ever shown.
const EDGE_KEY = 'onebase.edgeTabSeen';
function edgeTab() {
  let pulse = false;
  try {
    if (localStorage.getItem(EDGE_KEY) !== '1') { pulse = true; localStorage.setItem(EDGE_KEY, '1'); }
  } catch { /* storage unavailable: no pulse */ }
  return `<button class="edge-tab ${pulse ? 'pulse' : ''}" data-act="drawer" aria-label="OneBase menu"><span class="edge-grip"><i></i><i></i></span></button>`;
}

// ---------- the App look sheet (S2 M4) ----------
// A bottom sheet over the open app. state.sheet = { kind: 'look', id, look: a full look, plain: true when the plain
// OneBase look is chosen }. Every change re-draws the app behind the sheet with the pending look (effectiveLook), and
// nothing is saved until Save, which goes through saveSpec like any other spec edit (a new version, so Undo and
// Version history work). Cancel just drops the pending look.
const cap1 = (w) => w.charAt(0).toUpperCase() + w.slice(1);
function lookSummary(look) {
  const k = normalizeLook(look);
  return k ? `${cap1(k.mood)} · hue ${k.hue}` : 'Plain OneBase look';
}
const LOOK_SEGS = [
  ['mood', 'Mood', LOOK_MOODS.map((m) => [m, cap1(m)])],
  ['surface', 'Surface', LOOK_SURFACES.map((m) => [m, m === 'sheet' ? 'One sheet' : cap1(m)])],
  ['shape', 'Shape', LOOK_SHAPES.map((m) => [m, cap1(m)])],
  ['density', 'Density', LOOK_DENSITIES.map((m) => [m, cap1(m)])],
];
function lookSheet(s) {
  const k = s.look;
  const on = (v) => (!s.plain && v ? 'on' : '');
  const segs = LOOK_SEGS.map(([key, label, opts]) => `<section class="look-sec"><h3 class="cap" id="lk-${key}">${label}</h3>
      <div class="seg" role="radiogroup" aria-labelledby="lk-${key}">${opts.map(([v, text]) => `<button class="seg-btn ${on(k[key] === v)}" type="button" role="radio" aria-checked="${!s.plain && k[key] === v}" data-act="look-set" data-key="${key}" data-val="${v}">${esc(text)}</button>`).join('')}</div></section>`).join('');
  const starters = Object.entries(STARTER_LOOKS).map(([name, l]) => `<button class="look-chip ${on(lookEquals(k, l))}" type="button" aria-pressed="${!s.plain && lookEquals(k, l)}" data-act="look-start" data-name="${name}"><i style="background:${swatchColor(l.hue)}" aria-hidden="true"></i>${esc(cap1(name))}</button>`).join('');
  const swatches = HUE_STEPS.map((h) => `<button class="hue-sw ${on(k.hue === h)}" type="button" style="--sw:${swatchColor(h)}" aria-label="Hue ${h}" aria-pressed="${!s.plain && k.hue === h}" data-act="look-hue" data-hue="${h}"></button>`).join('');
  return `<div class="look-scroll"><div class="sheet-head"><div><h2>App look</h2><p>Changes show on the app behind this sheet. Nothing is kept until you save.</p></div></div>
    <section class="look-sec"><h3 class="cap">Starter looks</h3><div class="look-starters">${starters}</div></section>
    <section class="look-sec"><h3 class="cap" id="lk-hue">Colour</h3><div class="hue-grid" role="group" aria-labelledby="lk-hue">${swatches}</div>
      <div class="hue-fine"><input type="range" class="hue-range" min="0" max="359" step="1" value="${k.hue}" data-input="look-hue" aria-label="Fine hue"><output class="mono" aria-hidden="true">${k.hue}</output></div></section>
    ${segs}
    <button class="look-plain ${s.plain ? 'on' : ''}" type="button" aria-pressed="${!!s.plain}" data-act="look-plain">Plain OneBase look<span class="hint">No colours of its own. Removes the look from this app.</span></button>
    <!-- M4b: role overrides (Advanced, collapsed): background, surface, accent and text by role, contrast enforced. -->
    </div>
    <div class="sheet-actions look-actions"><button class="btn" type="button" data-act="close-sheet">Cancel</button><button class="btn primary" type="button" data-act="look-save">Save</button></div>`;
}
// The slider moves a lot of times a second, so it does not re-render (that would drop the drag): it re-colours the app
// and brings the sheet's own marks up to date in place.
function syncLookSheet() {
  const s = state.sheet;
  if (!s || s.kind !== 'look') return;
  const k = s.look;
  const mark = (el, v) => { el.classList.toggle('on', !s.plain && v); if (el.hasAttribute('aria-checked')) el.setAttribute('aria-checked', String(!s.plain && v)); if (el.hasAttribute('aria-pressed')) el.setAttribute('aria-pressed', String(!s.plain && v)); };
  $app.querySelectorAll('.hue-sw').forEach((el) => mark(el, Number(el.dataset.hue) === k.hue));
  $app.querySelectorAll('[data-act="look-set"]').forEach((el) => mark(el, k[el.dataset.key] === el.dataset.val));
  $app.querySelectorAll('.look-chip').forEach((el) => mark(el, lookEquals(k, STARTER_LOOKS[el.dataset.name])));
  const plain = $app.querySelector('.look-plain');
  if (plain) { plain.classList.toggle('on', !!s.plain); plain.setAttribute('aria-pressed', String(!!s.plain)); }
  const out = $app.querySelector('.hue-fine output');
  if (out) out.textContent = String(k.hue);
}
// A change from the sheet: update the pending look and redraw the app behind it.
function lookChange(mut, focus) {
  const s = state.sheet;
  if (!s || s.kind !== 'look') return;
  mut(s.look);
  s.plain = false;
  s.focus = focus || null;
  render();
}

function drawerSheet(s) {
  const i = getIface(s.id);
  const bound = Object.values(i.bindings).map((b) => `<b>${esc(b.table)}</b> (${esc(accessLabel(b.access).toLowerCase())})`).join(', ');
  const vs = versions(i.id);
  const last = vs[vs.length - 1];
  const tables = boundTables(i);
  const access = [...new Set(Object.values(i.bindings).map((b) => accessLabel(b.access).toLowerCase()))].join(', ');
  let rows = 0;
  for (const t of tables) { try { rows += rowCount(t); } catch { /* table gone: counts as 0 */ } }
  const row = (act, icon, label, sub = '', attrs = '') => `<button class="drawer-row" data-act="${act}" ${attrs}>${icon}<span class="dr-main"><span class="dr-label">${label}</span>${sub ? `<span class="dr-sub">${sub}</span>` : ''}</span>${ICON.chev}</button>`;
  const live = !!liveFlow(i);
  return `<div class="drawer-head"><span class="iface-ico ${live ? 'live' : ''}" aria-hidden="true">${esc(i.spec.icon || '◻️')}</span><div class="drawer-title"><h2>${esc(i.spec.name)}</h2><p class="mono">v${vs.length}${last ? ` · edited ${esc(relTime(last.at).toLowerCase())}` : ''}</p></div></div>
    <button class="drawer-agent" data-act="agent-open"><span class="drawer-agent-h">${ICON.edit}Edit with agent</span><span class="drawer-prompt"><span>Describe a change…</span><span class="drawer-send" aria-hidden="true">${ICON.send}</span></span></button>
    <div class="drawer-rows">
      ${row('back', ICON.homeLine, 'Home')}
      ${row('menu-bind', ICON.link, 'Data &amp; bindings', `<span class="mono">${esc(tables.join(', ') || 'no tables')}${access ? ` · ${esc(access)}` : ''}</span>`)}
      ${row('look-open', ICON.palette, 'App look', esc(lookSummary(i.spec.look)))}
      ${row('menu-history', ICON.history, 'Version history', `${vs.length} version${vs.length === 1 ? '' : 's'} · restore any`)}
      ${row('import-open', ICON.import, 'Import data…', 'CSV, TSV or JSON into this app', `data-iface="${esc(i.id)}"`)}
      ${row('import-history', ICON.history, 'Import history', 'Undo an import')}
      ${row('feedback', ICON.chat, 'Send feedback')}
    </div>
    <section class="drawer-sec" aria-labelledby="dr-provider"><h3 class="cap" id="dr-provider">Provider</h3>
      <button class="picker" data-act="key"><span>Claude (Anthropic)</span><span class="picker-meta">${getKey() ? 'Own key set' : 'Add your key'}${ICON.chev}</span></button>
      ${aiConsentRow()}
      <p class="hint builds"><span class="mono">?? of ??</span> builds left this month · cap TBD. Other providers can be added later.</p>
    </section>
    <section class="drawer-sec" aria-labelledby="dr-agent"><h3 class="cap" id="dr-agent">Agent</h3>
      <button class="glass-row tool-row" role="switch" aria-checked="${toolsEnabled(i, CATALOG_KEYS)}" data-act="agent-tool-switch" data-id="${esc(i.id)}"><span class="glass-label"><span>Agent tools</span><span class="hint">Let the agent chat use ${esc(i.spec.name)}, asking you first</span></span><span class="switch ${toolsEnabled(i, CATALOG_KEYS) ? 'on' : ''}" aria-hidden="true"><i></i></span></button>
      <p class="hint">Agent tools: interfaces from third-party marketplaces start off. Turn them on to let the agent read or change their data, always with your OK.</p>
    </section>
    <section class="drawer-sec" aria-labelledby="dr-appearance"><h3 class="cap" id="dr-appearance">Appearance</h3>${themeControl()}</section>
    <button class="drawer-uninstall" data-act="menu-uninstall">${ICON.trash}<span class="dr-main"><span class="dr-label">Uninstall interface</span><span class="dr-sub">Your ${esc(fmtCount(rows))} row${rows === 1 ? '' : 's'} stay in your database</span></span></button>
    <p class="drawer-note">${bound ? `Bound to ${bound}. ` : ''}Deleting this interface keeps the data.</p>`;
}

// ---------- the agent chat (0.7.0): the sheet the floating agent button opens ----------
// Own key: a live chat with tools (js/chat.js, js/tools.js). No key: scripted replies only (decision D4).
// The chat lives in memory: "Always allow" resets on New chat, on close and on reload.
const CATALOG_KEYS = new Set(CATALOG.map((c) => c.key));
// Tables fed by connectors are never read by the chat. There are no connectors yet, so the list is empty.
const CONNECTOR_TABLES = [];
// Free summary-only chat (0.7.2): no key, free AI on, and the server has not turned it down this session.
let freeChatDown = false;
const freeChatOn = () => chatPath({ key: getKey(), serverOn: serverAvailable(), down: freeChatDown }) === 'free';
const newAgentChat = () => ({ id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, items: [], api: [], freeApi: [], busy: false, ctl: null, always: false, inPlay: new Set(), showTools: false, stream: '', handoff: null });
state.agent = newAgentChat();
const consentWaiters = new Map(); // consent card id -> resolve(allowed)
let consentSeq = 0;

function agentItem(m, i) {
  if (m.role === 'user') return `<div class="msg me"><div class="bubble">${esc(m.text)}</div></div>`;
  if (m.role === 'agent') return `<div class="msg them"><div class="bubble">${esc(m.text)}</div></div>`;
  if (m.role === 'note') return `<p class="stopped">${esc(m.text)}</p>`;
  if (m.role === 'own-key') return `<div class="msg them"><div class="bubble agent-own-key">${ICON.lock}<span>${esc(m.text)}</span></div><div class="msg-actions"><button class="act" type="button" data-act="key"><span>Add your key</span></button></div></div>`;
  if (m.role === 'error') {
    return `<div class="msg them"><div class="bubble agent-error" role="alert">${esc(m.text)}</div>${m.retry && i === state.agent.items.length - 1 && !state.agent.busy ? `<div class="msg-actions"><button class="act" type="button" data-act="agent-retry" data-keepfocus>${ICON.retry}<span>Try again</span></button></div>` : ''}</div>`;
  }
  if (m.role === 'action') {
    return `<div class="agent-action ${m.undone ? 'undone' : ''}">${ICON.check}<span class="aa-text">${esc(m.text)}${m.undone ? ' · undone' : ''}</span>${m.undo && !m.undone ? `<button class="link" type="button" data-act="agent-undo" data-i="${i}">Undo</button>` : ''}</div>`;
  }
  if (m.role === 'consent') {
    const pending = m.status === 'pending';
    const params = m.params && m.params.length ? `<dl class="cc-params">${m.params.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd class="mono">${esc(v)}</dd></div>`).join('')}</dl>` : '';
    const status = m.status === 'allowed' ? 'Allowed' : m.status === 'denied' ? 'Denied' : m.status === 'auto' ? 'Allowed (always allow is on)' : '';
    return `<section class="consent-card ${m.kind === 'delete' ? 'danger' : ''}" role="group" aria-labelledby="cc-${m.id}-h">
      <p class="cap cc-where">${esc(m.where)}</p>
      <h3 class="cc-title" id="cc-${m.id}-h">${esc(m.title)}</h3>
      ${params}
      ${m.lines && m.lines.length ? `<ul class="cc-lines">${m.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
      ${m.always ? '<p class="cc-note">Asked even with Always allow: deletes, linked rows, changes to many rows and builds always ask.</p>' : ''}
      ${pending ? `<div class="cc-actions"><button class="btn" type="button" data-act="consent-deny" data-id="${m.id}">Deny</button><button class="btn primary" type="button" data-act="consent-allow" data-id="${m.id}">${esc(m.allowLabel || 'Allow')}</button></div>` : `<p class="cc-status">${esc(status)}</p>`}
    </section>`;
  }
  return '';
}

function agentToolsPanel() {
  const list = loadInterfaces();
  if (!list.length) return '<div class="agent-tools"><p class="hint">No interfaces installed yet.</p></div>';
  return `<div class="agent-tools" id="agent-tools-list"><p class="hint">Which interfaces the agent may use. Interfaces from third-party marketplaces start off.</p>${list.map((i) => {
    const on = toolsEnabled(i, CATALOG_KEYS);
    const n = availableTools(i, { excluded: CONNECTOR_TABLES }).length;
    return `<button class="glass-row tool-row" role="switch" aria-checked="${on}" data-act="agent-tool-switch" data-id="${esc(i.id)}"><span class="glass-label"><span>${esc(i.spec.name)}</span><span class="hint">${n} tool${n === 1 ? '' : 's'}${isThirdParty(i, CATALOG_KEYS) ? ' · Third-party' : ''}</span></span><span class="switch ${on ? 'on' : ''}" aria-hidden="true"><i></i></span></button>`;
  }).join('')}</div>`;
}

function agentChatSheet() {
  const c = state.agent;
  const live = !!getKey();
  const free = !live && freeChatOn();
  const empty = c.items.length ? '' : `<p class="agent-empty">${live ? 'Ask about your data, log something, or describe an interface to build. I ask before I read rows or change anything.' : free ? 'Ask about your interfaces and how much is in them. I ask before I work anything out.' : esc(NO_KEY_LINE)}</p>`;
  const chips = live || free || c.busy ? [] : SCRIPTED_CHAT;
  return `<div class="sheet-head agent-chat-head"><div><h2 id="agent-chat-h">Agent</h2><p>Your assistant for every interface.</p></div>
    <button class="icon-btn agent-new" type="button" data-act="agent-new" aria-label="New chat">${ICON.plus}</button>
    <button class="icon-btn agent-chat-close" data-act="close-sheet" aria-label="Close">${ICON.close}</button></div>
    <div class="agent-bar">
      <button class="glass-row always-row" role="switch" aria-checked="${c.always}" data-act="agent-always"><span class="glass-label"><span>Always allow for this chat</span><span class="hint">Reads and small changes. Resets when you close the chat.</span></span><span class="switch ${c.always ? 'on' : ''}" aria-hidden="true"><i></i></span></button>
      <button class="link agent-tools-btn" type="button" data-act="agent-tools" aria-expanded="${c.showTools}" aria-controls="agent-tools-list">Interface tools</button>
    </div>
    ${c.showTools ? agentToolsPanel() : ''}
    ${free ? `<p class="privacy free-chat-note">${ICON.lock}<span>${esc(FREE_CHAT_LINE)}</span></p>` : ''}
    <main class="scroll chat agent-log" aria-live="polite">${empty}${c.items.map(agentItem).join('')}${c.busy ? `${c.stream ? `<div class="msg them"><div class="bubble agent-stream">${esc(c.stream)}</div></div>` : ''}<div class="msg them"><div class="status" role="status"><i class="dot" aria-hidden="true"></i><span class="label">${c.waiting ? 'Waiting for you…' : 'Thinking…'}</span></div></div>` : ''}</main>
    ${composer('agent', chips, live ? 'Ask about your data…' : free ? 'Ask about your interfaces…' : 'Try an example below…', c.busy, { picker: false })}`;
}

const agentSummaries = () => loadInterfaces().map((i) => interfaceSummary(i, { enabled: toolsEnabled(i, CATALOG_KEYS), excluded: CONNECTOR_TABLES }));
// Free chat: the structured summary (names, columns, counts, summary tool names); never row values.
const freeSummaries = () => loadInterfaces().map((i) => {
  const on = toolsEnabled(i, CATALOG_KEYS);
  return freeSummary(interfaceSummary(i, { enabled: on, excluded: CONNECTOR_TABLES }), on ? availableTools(i, { excluded: CONNECTOR_TABLES }) : []);
});
const onScreenId = () => (state.view && state.view.type === 'iface' ? state.view.id : null);

// Tool definitions for one step: built-ins, then the interface on screen, then the ones the model loaded with
// list_tools; on Home, every interface whose tools are on (up to MAX_TOOLS_PER_TURN in all).
function agentToolDefs(c, free = false) {
  const all = loadInterfaces();
  const on = all.filter((i) => toolsEnabled(i, CATALOG_KEYS));
  const defs = free ? freeBuiltinTools(all.map((i) => i.id)) : builtinTools(all.map((i) => i.id));
  const here = onScreenId();
  const order = [...(here ? [here] : []), ...c.inPlay, ...(here ? [] : on.map((i) => i.id))];
  const seen = new Set();
  for (const id of order) {
    if (seen.has(id)) continue;
    seen.add(id);
    const i = on.find((x) => x.id === id);
    if (!i) continue;
    for (const t of availableTools(i, { excluded: CONNECTOR_TABLES })) {
      if (defs.length >= MAX_TOOLS_PER_TURN) break;
      if (!free) defs.push(toolDefinition(t));
      else if (isFreeTool(t)) defs.push(freeToolDefinition(toolDefinition(t), t)); // summary tools only
    }
  }
  return defs;
}

function flushStream(c) {
  if (c.stream && c.stream.trim()) c.items.push({ role: 'agent', text: c.stream.trim() });
  c.stream = '';
}
function askConsent(c, card) {
  const id = ++consentSeq;
  c.items.push({ ...card, role: 'consent', id, status: 'pending' });
  c.waiting = id;
  forceBottom = true;
  agentFocus = `[data-act="consent-allow"][data-id="${id}"]`;
  render();
  return new Promise((resolve) => consentWaiters.set(id, (ok) => {
    const it = c.items.find((x) => x.role === 'consent' && x.id === id);
    if (it) it.status = ok ? 'allowed' : 'denied';
    if (c.waiting === id) c.waiting = null;
    resolve(ok);
  }));
}
function denyAllConsents() {
  for (const [id, res] of [...consentWaiters]) { consentWaiters.delete(id); res(false); }
}

// Free chat: a row read or change shows the "add your own key" message; nothing is read or sent.
function ownKeyNote(c) {
  flushStream(c);
  if (!c.items.some((m, k) => m.role === 'own-key' && k === c.items.length - 1)) c.items.push({ role: 'own-key', text: OWN_KEY_LINE });
  render();
}
async function agentCall(c, name, input, free = false) {
  if (state.agent !== c) return { content: 'This chat was closed.', isError: true };
  const all = loadInterfaces();
  if (name === 'onebase__list_tools') {
    const i = all.find((x) => x.id === input.interface);
    if (!i) return { content: 'No installed interface has that id.', isError: true };
    if (!toolsEnabled(i, CATALOG_KEYS)) return { content: `Tools for ${i.spec.name} are off. The person can turn them on under Interface tools.`, isError: true };
    c.inPlay.add(i.id);
    const ts = availableTools(i, { excluded: CONNECTOR_TABLES }).filter((t) => !free || isFreeTool(t));
    return { content: JSON.stringify({ interface: i.id, tools: ts.map((t) => ({ name: t.qualified, description: t.description })) }) };
  }
  if (name === 'onebase__compare') {
    // "Ask your life": aggregates over two interfaces, one consent card. Own key only (free chat never offers it).
    if (free) { ownKeyNote(c); return { content: 'Needs the person\'s own key: free chat gets summaries only.', isError: true }; }
    const eligible = all.filter((i) => toolsEnabled(i, CATALOG_KEYS));
    let pv;
    try { pv = previewCompare(input, eligible, { excluded: CONNECTOR_TABLES }); } catch (e) { pv = { error: e.message }; }
    if (pv.error) return { content: `Error: ${pv.error}`, isError: true };
    flushStream(c);
    const card = { kind: 'read', where: 'Ask your life · compare', title: pv.title, params: pv.params, lines: pv.lines, always: false };
    let ok = true;
    if (c.always) c.items.push({ ...card, role: 'consent', id: ++consentSeq, status: 'auto' });
    else ok = await askConsent(c, card);
    if (state.agent !== c) ok = false;
    const logIt = (status) => { if (isWritable()) logAction({ chat: c.id, iface: null, tool: name, op: 'compare', params: input, status }); };
    if (!ok) { logIt('denied'); return { content: 'The person denied this action. Do not try it again in this message.', isError: true }; }
    try {
      const out = runCompare(pv.plan);
      logIt('done');
      const text = `Compared ${pv.plan.a.name} with ${pv.plan.b.name} by ${pv.plan.bucket}`;
      c.items.push({ role: 'action', text, undo: null, logId: null });
      render();
      return { content: JSON.stringify(out), summary: text };
    } catch (e) {
      logIt('failed');
      c.items.push({ role: 'error', text: `compare failed: ${e.message}` });
      render();
      return { content: `Error: ${e.message}`, isError: true };
    }
  }
  if (free && name === 'onebase__needs_own_key') { ownKeyNote(c); return { content: JSON.stringify({ shown: true }) }; }
  if (free && (name === 'onebase__build_interface' || name === 'onebase__edit_interface')) return { content: 'Building is not available in free chat. Use New interface.', isError: true };
  if (name === 'onebase__build_interface' || name === 'onebase__edit_interface') {
    const edit = name === 'onebase__edit_interface';
    const request = String(input.request || '').trim().slice(0, 500);
    const i = edit ? all.find((x) => x.id === input.interface) : null;
    if (!request) return { content: 'request is required.', isError: true };
    if (edit && !i) return { content: 'No installed interface has that id.', isError: true };
    flushStream(c);
    const ok = await askConsent(c, {
      kind: 'build', where: edit ? i.spec.name : 'New interface', always: true,
      title: edit ? `Change ${i.spec.name} with the builder?` : 'Build a new interface with the builder?',
      params: [['request', request]],
      lines: [edit ? 'Uses Sonnet with your key, about 2 to 9 cents.' : 'Uses Sonnet with your key, about 7 to 16 cents.', 'You review it and can undo.'],
      allowLabel: edit ? 'Open the builder' : 'Build it',
    });
    logAction({ chat: c.id, iface: i ? i.id : null, tool: name, op: edit ? 'edit' : 'build', params: { request }, status: ok ? 'handed-off' : 'denied' });
    if (!ok) return { content: 'The person said no to building this.', isError: true };
    c.handoff = { kind: edit ? 'edit' : 'build', request, iface: i ? i.id : null };
    return { content: 'Handed to the builder. The person continues there.', handoff: true };
  }
  const sp = splitName(name);
  const iface = sp && all.find((x) => x.id === sp.iface);
  if (!iface || !toolsEnabled(iface, CATALOG_KEYS)) return { content: 'Unknown tool, or that interface\'s tools are off.', isError: true };
  const tool = availableTools(iface, { excluded: CONNECTOR_TABLES }).find((t) => t.name === sp.tool);
  if (!tool) return { content: 'Unknown tool.', isError: true };
  // Free chat: row reads and changes never run (D1, D8). The model was not offered them; refuse anyway.
  if (free && !isFreeTool(tool)) { ownKeyNote(c); return { content: 'Needs the person\'s own key: free chat gets summaries only.', isError: true }; }
  const path = free ? 'server' : 'own';
  const write = WRITE_OPS.includes(tool.op);
  let pv;
  try { pv = previewTool(iface, tool, input, { path }); } catch (e) { pv = { error: e.message }; }
  if (pv.error) return { content: `Error: ${pv.error}`, isError: true };
  if (write && !isWritable()) return { content: 'Error: OneBase is open in another tab, so nothing can be changed here.', isError: true, failedWrite: true };
  flushStream(c);
  const card = { kind: pv.kind, where: `${iface.spec.name} · ${tool.name}`, title: pv.title, params: pv.params, lines: pv.lines || [], always: pv.mustAsk };
  let ok = true;
  if (c.always && !pv.mustAsk) c.items.push({ ...card, role: 'consent', id: ++consentSeq, status: 'auto' });
  else ok = await askConsent(c, card);
  if (state.agent !== c) ok = false;
  if (!ok) {
    if (isWritable()) logAction({ chat: c.id, iface: iface.id, tool: tool.name, op: tool.op, params: pv.values, status: 'denied' });
    return { content: 'The person denied this action. Do not try it again in this message.', isError: true };
  }
  try {
    const r = executeTool(iface, tool, pv, { path });
    const logId = isWritable() ? logAction({ chat: c.id, iface: iface.id, tool: tool.name, op: tool.op, params: pv.values, rowIds: r.rowIds, status: 'done' }) : null;
    c.items.push({ role: 'action', text: `${iface.spec.name}: ${r.summary}`, undo: r.undo || null, logId });
    if (r.navigate) {
      const home = homeScreenId(iface.spec);
      const tab = tabsOf(iface.spec).some((t) => t.screen === r.navigate.screen);
      state.view = { type: 'iface', id: iface.id, stack: r.navigate.screen === home || tab ? [r.navigate.screen] : [home, r.navigate.screen] };
    }
    if (write) whenSaved().then((saved) => { if (!saved) render(); });
    render();
    return { content: r.content, summary: `${iface.spec.name}: ${r.summary}` };
  } catch (e) {
    if (isWritable()) logAction({ chat: c.id, iface: iface.id, tool: tool.name, op: tool.op, params: pv.values, status: 'failed' });
    c.items.push({ role: 'error', text: `${tool.name} failed: ${e.message}` });
    render();
    return { content: `Error: ${e.message}`, isError: true, failedWrite: write };
  }
}

async function sendAgent(text) {
  const c = state.agent;
  if (c.busy) return;
  c.items.push({ role: 'user', text });
  forceBottom = true;
  let free = freeChatOn();
  if (getKey() || free) {
    // The one-time AI disclosure. "Not now" sends nothing and answers with the scripted replies, like no key.
    c.busy = true;
    render();
    const ok = await ensureAiConsent();
    c.busy = false;
    if (!ok) {
      if (state.agent === c) {
        c.items.push({ role: 'note', text: 'Nothing was sent. AI stays off until you say yes.' });
        c.items.push({ role: 'agent', text: scriptedChat(text, agentSummaries()) });
        render();
      }
      return;
    }
    free = freeChatOn();
  }
  if (!getKey() && !free) {
    // D4: no key (and no free chat) means scripted replies, worked out on the device. Nothing is sent.
    c.items.push({ role: 'agent', text: scriptedChat(text, agentSummaries()) });
    render();
    return;
  }
  c.busy = true;
  c.ctl = new AbortController();
  c.stream = '';
  render();
  // Free chat (0.7.2): summaries only over the free server; own key: the full chat straight to Anthropic.
  const host = free
    ? { summary: () => freeSummaries(), tools: () => agentToolDefs(c, true), call: (n, input) => agentCall(c, n, input, true) }
    : { summary: () => summaryText(agentSummaries(), onScreenId()), tools: () => agentToolDefs(c), call: (n, input) => agentCall(c, n, input) };
  let out = null;
  try {
    out = await runChat({ messages: free ? c.freeApi : c.api, userText: text, host, signal: c.ctl.signal, ...(free ? { transport: FREE_TRANSPORT } : {}), onText: (t) => {
      c.stream = t;
      const el = $app.querySelector('.agent-stream');
      if (el) el.textContent = t; else if (state.agent === c && state.sheet && state.sheet.kind === 'agent-chat') render();
    } });
  } catch (e) {
    if (state.agent === c) {
      c.stream = '';
      if (e && e.name === 'AbortError') c.items.push({ role: 'note', text: 'Stopped.' });
      else if (free && e && e.fallback) {
        // Free chat is used up, paused or not on the server yet: say so, then answer with the scripted replies.
        freeChatDown = true;
        c.items.push({ role: 'note', text: e.message });
        c.items.push({ role: 'agent', text: scriptedChat(text, agentSummaries()) });
      } else c.items.push({ role: 'error', text: (e && e.message) || String(e), retry: text });
    }
  }
  denyAllConsents();
  c.busy = false;
  c.ctl = null;
  c.waiting = null;
  if (state.agent !== c) return;
  if (out) {
    c.stream = '';
    if (free) c.freeApi = out.messages; else c.api = out.messages;
    c.tokens = out.tokens;
    if (out.reply) c.items.push({ role: 'agent', text: out.reply });
  }
  const h = c.handoff;
  c.handoff = null;
  if (h && out && out.stopped === 'handoff') { startHandoff(h); return; }
  forceBottom = true;
  render();
}

// Build or edit through chat: the existing builder pipeline, unchanged (plan, validate, lint, one repair, preview
// with Keep / Undo). The chat model never writes a spec.
function startHandoff(h) {
  state.sheet = null;
  if (h.kind === 'build') {
    state.drafts.new = '';
    state.view = { type: 'new', id: newDraftId(), chat: [], draft: null, busy: false, installedId: null };
    sendNew(h.request);
    return;
  }
  const saved = ui.stacks[h.iface];
  state.view = { type: 'iface', id: h.iface, stack: Array.isArray(saved) ? [...saved] : undefined, stopped: false };
  state.sheet = { kind: 'agent', id: h.iface, fresh: true };
  sendIface(h.request);
}

function agentSheet(s) {
  const v = state.view;
  const iface = getIface(s.id);
  const vs = versions(iface.id);
  const last = vs[vs.length - 1];
  return `<div class="agent-top"><div class="grabber"></div><button class="icon-btn agent-close" data-act="close-sheet" aria-label="Close">${ICON.close}</button></div>
  <div class="version-bar"><span class="v-text"><b>Version ${vs.length}</b> · ${esc(last ? last.note : '')}</span>
    <button class="link" data-act="undo" ${vs.length < 2 ? 'disabled' : ''}>Undo</button><button class="link" data-act="history">History</button></div>
  <main class="scroll chat">${privacyNote()}${bubbles(iface.chat, vs.length)}${v.busy ? statusLine(v) : ''}</main>
  ${composer(s.id, getKey() ? [] : scriptedSuggestions(iface.spec), 'Ask about it or request a change…', v.busy)}`;
}

// ---------- feedback ----------

// Last few console errors (messages only) so a bug report says what broke.
const errorRing = [];
const pushError = (m) => { errorRing.push(String(m == null ? '' : m).slice(0, 200)); if (errorRing.length > 5) errorRing.shift(); };
addEventListener('error', (e) => pushError(e.message || (e.error && e.error.message) || 'Error'));
addEventListener('unhandledrejection', (e) => pushError(`Unhandled rejection: ${(e.reason && e.reason.message) || e.reason}`));

const FB_KINDS = [['bug', 'Bug'], ['idea', 'Idea'], ['other', 'Other']];
// What the person has typed so far. Kept until it is sent, so closing the sheet by accident loses nothing.
state.fbDraft = { kind: 'bug', note: '', images: [] };

// Table and column names only, never rows.
function feedbackContext(prev) {
  const v = state.view;
  const ctx = {
    tab: state.tab, screen: v ? (v.type === 'new' ? 'new' : null) : state.tab, interface: null, stack: null, spec: null, bindings: null,
    agentOpen: !!(prev && prev.kind === 'agent'), errors: [...errorRing], online: navigator.onLine !== false, saveState: getSaveState().status,
    device: { userAgent: navigator.userAgent || '', viewport: `${window.innerWidth}x${window.innerHeight}`, standalone: isStandalone(), language: navigator.language || '' },
  };
  try {
    const iface = v && v.type === 'iface' ? getIface(v.id) : null;
    if (iface) {
      const stack = screenStack(iface);
      ctx.interface = { id: iface.id, name: iface.spec.name };
      ctx.stack = [...stack];
      ctx.screen = topOf(stack).id;
      ctx.spec = iface.spec;
      ctx.bindings = Object.fromEntries(Object.entries(iface.bindings).map(([slot, b]) => [slot, { table: b.table, access: b.access, columns: b.columns }]));
    }
  } catch (e) { pushError(e.message); }
  return ctx;
}

function feedbackSheet(s) {
  const d = state.fbDraft;
  const full = d.images.length >= MAX_IMAGES;
  const thumbs = d.images.map((src, i) => `<span class="fb-thumb"><img src="${esc(src)}" alt="Attached picture ${i + 1}"><button class="fb-x" type="button" data-act="fb-remove" data-i="${i}" aria-label="Remove picture ${i + 1}">${ICON.close}</button></span>`).join('');
  return `<div class="sheet-head"><div><h2>Send feedback</h2><p>Tell us what went wrong, or what you wish it did.</p></div></div>
    <div class="seg" role="group" aria-label="Kind of feedback">${FB_KINDS.map(([k, label]) => `<button class="seg-btn ${d.kind === k ? 'on' : ''}" type="button" data-act="fb-kind" data-kind="${k}" aria-pressed="${d.kind === k}">${esc(label)}</button>`).join('')}</div>
    <textarea class="fb-note" name="fbnote" rows="4" placeholder="What happened? What did you expect?" aria-label="Your note" autocapitalize="sentences">${esc(d.note)}</textarea>
    <div class="fb-pics">${thumbs}
      <label class="btn small fb-add ${full ? 'disabled' : ''}">${full ? `${MAX_IMAGES} pictures max` : 'Add picture'}<input type="file" accept="image/*" multiple data-change="fb-files" hidden ${full ? 'disabled' : ''}></label></div>
    <p class="hint fb-tip">Tip: take a screenshot first, then add it here.</p>
    <details class="fb-info" data-fbinfo ${s.info ? 'open' : ''}><summary>What gets sent</summary>
      <ul><li>Your note</li><li>The pictures you attach</li><li>App version</li><li>Device and browser info</li><li>Which screen you were on</li><li>The current interface's definition (spec) and the names of the tables and columns it uses</li></ul>
      <p><b>Rows from your tables are not sent.</b> ${feedbackConfigured() ? (hasInboxConsent() ? 'It goes to the OneBase team\'s feedback inbox.' : 'It is saved here first. Uploading to the inbox needs your permission, because screenshots may show your data and the report leaves this device.') : 'Nothing leaves this device unless the app is set up with a feedback inbox and you allow uploads.'}</p></details>
    ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}
    <div class="sheet-actions"><button class="btn" data-act="close-sheet">Cancel</button><button class="btn primary" data-act="fb-send" ${d.note.trim() && !s.busy ? '' : 'disabled'}>Send</button></div>`;
}

function openFeedback() {
  const cur = state.sheet;
  if (state.block || (cur && (cur.kind === 'feedback' || cur.kind === 'restore'))) return;
  state.sheet = { kind: 'feedback', fresh: true, focusNote: true, info: false, error: null, busy: false, ctx: feedbackContext(cur), returnTo: cur && cur.kind === 'agent' ? cur : null };
  render();
}

// Downscale to at most 1600px on the long side, as a JPEG.
async function shrinkImage(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('decode')); i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function pickFeedbackFiles(input) {
  const files = [...(input.files || [])];
  input.value = '';
  const d = state.fbDraft;
  let failed = false;
  for (const f of files) {
    if (d.images.length >= MAX_IMAGES) break;
    try { d.images.push(await shrinkImage(f)); } catch { failed = true; }
  }
  if (failed) toast('Couldn\'t read that picture');
  if (state.sheet && state.sheet.kind === 'feedback') render();
}

// Upload in the background when a feedback inbox is configured and v2 consent is granted.
// Only the writer tab touches the database. Never uploads without consent.
function syncInBackground() {
  if (state.block || !isWritable() || !feedbackConfigured() || !hasInboxConsent()) return Promise.resolve(null);
  return syncFeedback().then((r) => { if (!state.block && !state.sheet) render(); return r; });
}

// Ask before the first upload (and on first open when an inbox is configured). Existing
// installs that used to upload silently must see this, because only v2 consent counts.
function openInboxConsent({ force } = {}) {
  if (state.block) return false;
  if (!feedbackConfigured() || (!force && inboxConsent() != null)) return false;
  const cur = state.sheet;
  if (cur && cur.kind === 'fb-consent') return true;
  state.sheet = { kind: 'fb-consent', fresh: true, returnTo: cur && cur.kind !== 'fb-consent' ? cur : null };
  render();
  return true;
}

// ----- AI disclosure (js/ai-consent.js): one sheet, asked before the first call that sends anything to an AI -----
function aiConsentSheet() {
  const t = AI_CONSENT_COPY;
  return `<div class="sheet-head"><div><h2 id="ai-consent-h">${esc(t.title)}</h2></div></div>
    <div id="ai-consent-b" class="ai-consent-body">${t.body.map((x) => `<p>${esc(x)}</p>`).join('')}</div>
    <div class="sheet-actions"><button class="btn" data-act="ai-consent-no">${esc(t.no)}</button><button class="btn primary" data-act="ai-consent-yes">${esc(t.yes)}</button></div>`;
}
let aiConsentResolve = null;
function askAiConsent() {
  return new Promise((resolve) => {
    if (aiConsentResolve) aiConsentResolve(false);
    aiConsentResolve = resolve;
    const cur = state.sheet;
    state.sheet = { kind: 'ai-consent', fresh: true, focusIn: true, returnTo: cur && cur.kind !== 'ai-consent' ? cur : null };
    render();
  });
}
setConsentAsker(askAiConsent);
function closeAiConsent(ok) {
  const s = state.sheet;
  const done = aiConsentResolve;
  aiConsentResolve = null;
  state.sheet = s && s.kind === 'ai-consent' ? s.returnTo || null : s;
  if (ok) setAiConsent(true); else if (done) toast('Nothing was sent');
  if (done) done(ok);
  render();
}
// A settings row: see whether this device shares prompts with the AI, and take that back.
function aiConsentRow() {
  const on = hasAiConsent();
  return `<button class="glass-row tool-row" role="switch" aria-checked="${on}" data-act="ai-consent-toggle"><span class="glass-label"><span>AI data sharing: ${on ? 'On' : 'Off'}</span><span class="hint">${on ? 'Your prompts and app details go to Anthropic\'s Claude. Turn off to be asked again.' : 'You\'ll be asked before anything goes to the AI.'}</span></span><span class="switch ${on ? 'on' : ''}" aria-hidden="true"><i></i></span></button>`;
}

function consentSheet() {
  return `<div class="sheet-head"><div><h2>Send feedback to the inbox?</h2>
    <p>Feedback can include screenshots that may show your data. If you allow this, it leaves this device and is sent to the OneBase team's feedback inbox.</p>
    <p>Rows from your tables are not sent. You can change this later in My Data.</p></div></div>
    <div class="sheet-actions"><button class="btn" data-act="fb-consent-deny">Keep on this device</button><button class="btn primary" data-act="fb-consent-allow">Allow uploads</button></div>`;
}

// ----- shake to send feedback -----
const SHAKE_KEY = 'onebase.shakeFeedback';
const shakeSupported = () => typeof window.DeviceMotionEvent !== 'undefined';
const needsMotionPermission = () => shakeSupported() && typeof DeviceMotionEvent.requestPermission === 'function';
const shake = { on: false, attached: false, last: null, hits: [], cool: 0 };
function onMotion(e) {
  // Strength of the movement without gravity. iOS gives `acceleration` on real devices; when it is
  // missing, take gravity (about 9.8) out of the total instead.
  const l = e.acceleration;
  const g = e.accelerationIncludingGravity;
  let mag;
  if (l && l.x != null) mag = Math.hypot(l.x, l.y || 0, l.z || 0);
  else if (g && g.x != null) mag = Math.abs(Math.hypot(g.x, g.y || 0, g.z || 0) - 9.81);
  else return;
  if (mag < 13) return; // a deliberate shake peaks well above this; walking does not
  const now = Date.now();
  if (shake.last && now - shake.last < 90) return; // one hit per swing, not per sensor reading
  shake.last = now;
  shake.hits = shake.hits.filter((t) => now - t < 1200);
  shake.hits.push(now);
  if (shake.hits.length < 3 || now < shake.cool) return;
  shake.hits = [];
  shake.cool = now + 2500;
  if (!state.block && !(state.sheet && state.sheet.kind === 'feedback')) openFeedback();
}
function setShake(on) {
  shake.on = on;
  if (on && !shake.attached) { addEventListener('devicemotion', onMotion); shake.attached = true; }
  if (!on && shake.attached) { removeEventListener('devicemotion', onMotion); shake.attached = false; }
  shake.last = null;
  shake.hits = [];
  try { localStorage.setItem(SHAKE_KEY, on ? '1' : '0'); } catch { /* storage unavailable */ }
}
async function enableShake() {
  if (!shakeSupported()) return false;
  try {
    if (needsMotionPermission()) {
      const result = await DeviceMotionEvent.requestPermission();
      // iOS returns 'granted' or 'denied'. Some Chromium builds expose this
      // function but return 'prompt' and never show a dialog — still allow the
      // toggle; synthesized or permitted motion events can then fire.
      if (result === 'denied') return false;
    }
  } catch { return false; }
  setShake(true);
  return true;
}
// On later launches iOS needs the permission again and only allows asking from a tap. So if the
// silent attempt fails, keep the user's choice and ask on their next tap instead of turning it off.
async function restoreShake() {
  let want = false;
  try { want = localStorage.getItem(SHAKE_KEY) === '1'; } catch { /* storage unavailable */ }
  if (!want || !shakeSupported()) return;
  if (await enableShake()) { if (!state.block) render(); return; }
  const onTap = async () => {
    removeEventListener('pointerup', onTap, true);
    if (shake.on) return;
    if (await enableShake()) { if (!state.block) render(); } else setShake(false);
  };
  addEventListener('pointerup', onTap, true);
}

function feedbackCard() {
  const rows = listFeedback();
  const configured = feedbackConfigured();
  const sent = rows.filter((r) => r.status === 'sent').length;
  const waiting = rows.filter((r) => r.status !== 'sent').length;
  const label = { sent: 'Sent', pending: 'Waiting', failed: 'Failed' };
  const list = rows.slice(0, 20).map((r) => {
    const first = String(r.note || '').split('\n')[0];
    return `<div class="row item fb-item"><span class="item-main"><span class="item-title">${esc(first || '(no note)')}</span>
      <span class="item-sub">${esc(r.kind)} · ${esc(fmtDate(String(r.created_at || '').slice(0, 10)))}${r.status === 'failed' && r.error ? ` · ${esc(r.error)}` : ''}</span></span>
      <span class="badge ${r.status === 'sent' ? 'ok' : r.status === 'failed' ? 'bad' : 'read'}">${esc(label[r.status] || r.status)}</span>
      <button class="icon-btn sm" data-act="fb-copy" data-id="${esc(r.id)}" aria-label="Copy feedback">${ICON.copy}</button>
      <button class="icon-btn sm" data-act="fb-delete" data-id="${esc(r.id)}" aria-label="Delete feedback">${ICON.close}</button></div>`;
  }).join('');
  const toggle = shakeSupported() ? `<div class="row"><span class="item-main"><span class="item-title">Shake to send feedback</span><span class="item-sub">Shake your phone to open the feedback form.</span></span>
      <button class="switch ${shake.on ? 'on' : ''}" type="button" role="switch" aria-checked="${shake.on}" aria-label="Shake to send feedback" data-act="shake-toggle"><i></i></button></div>` : '';
  return `<section class="block" id="feedback-card">
    <div class="table-head"><h3 class="table-name">Feedback</h3><span class="count">${sent} sent · ${waiting} waiting</span></div>
    <p class="used-by">${configured ? (hasInboxConsent() ? 'Sent to the OneBase team\'s feedback inbox, only after you allow it. Never your table rows.' : inboxConsent() === 'denied' ? 'Inbox uploads are off. Feedback stays on this device. Never your table rows.' : 'An inbox is available. You\'ll be asked before anything is uploaded. Never your table rows.') : 'Saved on this device'}</p>
    <div class="card">${configured ? `<div class="row"><span class="item-main"><span class="item-title">Upload feedback to the inbox</span><span class="item-sub">Screenshots may show your data, and the report leaves this device.</span></span>
      <button class="switch ${hasInboxConsent() ? 'on' : ''}" type="button" role="switch" aria-checked="${hasInboxConsent()}" aria-label="Upload feedback to the inbox" data-act="fb-inbox-toggle"><i></i></button></div>` : ''}${toggle}${list || '<div class="row"><span class="item-sub">No feedback yet. Use the speech bubble at the top of Home.</span></div>'}</div>
    <div class="sheet-actions">${configured && hasInboxConsent() && pendingCount() ? '<button class="btn" data-act="fb-sync">Send waiting feedback</button>' : ''}${rows.length ? '<button class="btn primary" data-act="fb-copy-all">Copy all</button>' : ''}</div>
  </section>`;
}

// ---------- sheets ----------

// A table that is only missing some needed columns can be extended instead of replaced.
// Returns the columns to add, or null when the table fits already or can't be fixed by adding.
function extendWith(need, table) {
  if (matchTable(need, table).ok) return null;
  const cols = columns(table);
  const missing = [];
  for (const c of need.columns) {
    const hit = cols.find((t) => t.name.toLowerCase() === c.key.toLowerCase());
    if (!hit) { if (c.key.toLowerCase() === 'id') return null; missing.push(c); } else if (!kindsFit(c.kind, hit.kind)) return null;
  }
  return missing.length ? missing : null;
}

function bindSheet(s) {
  const tables = userTables();
  const needs = s.spec.needs.map((need) => {
    const c = candidates(need);
    const choice = s.choice[need.slot];
    const ext = {};
    for (const m of c.all) if (!m.ok) { const x = extendWith(need, m.table); if (x) ext[m.table] = x; }
    const opts = [...c.all].sort((a, b) => (b.table === c.suggested) - (a.table === c.suggested) || (b.ok || !!ext[b.table]) - (a.ok || !!ext[a.table])).map((m) => `<option value="${esc(m.table)}" ${choice.table === m.table ? 'selected' : ''} ${m.ok || ext[m.table] ? '' : 'disabled'}>${esc(m.table)}${m.table === c.suggested ? ' (suggested)' : ext[m.table] ? ` (adds ${ext[m.table].map((x) => esc(x.key)).join(', ')})` : m.ok ? '' : ' (columns don\'t fit)'}</option>`).join('');
    let detail;
    if (choice.table === '__new__') {
      detail = `<label class="row field"><span class="field-label">Name</span><input type="text" data-input="bind-name" data-slot="${esc(need.slot)}" value="${esc(choice.newName)}" autocapitalize="off" autocomplete="off"></label>
        <p class="map">A new empty table with ${need.columns.map((x) => esc(x.key)).join(', ')}.</p>`;
    } else {
      const add = extendWith(need, choice.table);
      const m = matchTable(need, choice.table);
      const rest = need.columns.filter((x) => !add || !add.includes(x));
      detail = `${add ? `<p class="map">Adds column ${add.map((x) => `${esc(x.key)} (${esc(x.kind)})`).join(', ')} to ${esc(choice.table)}. Existing rows keep their data; the new column starts empty.</p>` : ''}
        ${rest.length ? `<p class="map">${rest.map((x) => `${esc(x.key)} → ${esc(m.columns[x.key] || '?')}`).join(' · ')}</p>` : ''}
        ${need.columns.some((x) => x.kind === 'ref') ? `<p class="map">${need.columns.filter((x) => x.kind === 'ref').map((x) => `${esc(need.slot)} → ${esc(x.to)}`).join(' · ')} (each row belongs to one ${esc(need.columns.find((x) => x.kind === 'ref').to)} row)</p>` : ''}`;
    }
    return `<div class="card need">
      <div class="need-head"><b>${esc(need.label || need.slot)}</b><span class="badge ${need.access}">${accessLabel(need.access)}</span></div>
      <p class="need-cols">Needs a table with ${need.columns.map((x) => `<span class="kind">${esc(x.kind)}${x.kind === 'ref' ? ` → ${esc(x.to)}` : ''}</span>`).join(' ')}</p>
      <label class="row field"><span class="field-label">Table</span><select data-change="bind-table" data-slot="${esc(need.slot)}">${opts}<option value="__new__" ${choice.table === '__new__' ? 'selected' : ''}>Create new table…</option></select></label>
      ${detail}
      <p class="access-line ${need.access === 'delete' ? 'danger' : ''}">${esc(accessLine(need.access))}</p>
    </div>`;
  }).join('');
  const install = s.mode === 'install';
  return `<div class="sheet-head">${appIcon(s.spec)}<div><h2>${install ? 'Connect data' : s.mode === 'respec' ? 'This change needs data access' : 'Data bindings'}</h2>
      <p>${esc(s.spec.name)} ${install ? 'is asking for:' : 'uses:'}</p></div></div>
    ${needs}
    <p class="hint">It gets nothing else. ${tables.length > 1 ? 'Your other tables stay invisible to it.' : ''}</p>
    ${install ? installToolsLine(s) : ''}
    ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}
    <div class="sheet-actions"><button class="btn" data-act="bind-deny">${install ? 'Deny' : 'Cancel'}</button><button class="btn primary" data-act="bind-allow">${install ? 'Allow' : 'Save'}</button></div>`;
}

// D6: the install sheet lists the agent tools an interface brings; third-party ones stay off until turned on.
function installToolsLine(s) {
  let names = [];
  try { names = toolsOf(s.spec).map((t) => t.name); } catch { names = []; }
  if (!names.length) return '';
  const market = isThirdParty({ source: s.source }, CATALOG_KEYS);
  return `<p class="hint install-tools">Agent tools: <span class="mono">${names.map(esc).join(', ')}</span>. ${market ? 'Off until you turn them on in the agent chat (Interface tools) or the interface menu.' : 'The agent asks you before each use.'}</p>`;
}

function openBind(spec, opts) {
  const choice = {};
  for (const need of spec.needs) {
    const cur = opts.bindings && opts.bindings[need.slot];
    const c = candidates(need);
    const taken = userTables();
    let newName = need.slot;
    for (let n = 2; taken.includes(newName); n++) newName = `${need.slot}_${n}`;
    const fits = (t) => taken.includes(t) && (matchTable(need, t).ok || !!extendWith(need, t));
    let pick = cur && fits(cur.table) ? cur.table : null;
    // A renamed slot has no binding of its own: try the tables of bindings the new spec no longer uses.
    if (!pick && !cur && opts.bindings) {
      pick = Object.keys(opts.bindings).filter((k) => !spec.needs.some((n) => n.slot === k)).map((k) => opts.bindings[k].table).find(fits) || null;
    }
    choice[need.slot] = { table: pick || c.suggested || '__new__', newName };
  }
  state.sheet = { kind: 'bind', spec, choice, fresh: true, ...opts };
  render();
}

function menuSheet(s) {
  const i = getIface(s.id);
  return `<div class="sheet-head">${appIcon(i.spec)}<div><h2>${esc(i.spec.name)}</h2><p>${esc(i.spec.description || '')}</p></div></div>
    <div class="card"><button class="row action" data-act="menu-bind">Change data bindings</button>
    <button class="row action" data-act="menu-history">Version history</button>
    <button class="row action" data-act="import-open" data-iface="${esc(i.id)}">Import data…</button>
    <button class="row action danger" data-act="menu-uninstall">Uninstall</button></div>
    <button class="btn wide" data-act="close-sheet">Cancel</button>`;
}

function uninstallSheet(s) {
  const i = getIface(s.id);
  const tables = [...new Set(Object.values(i.bindings).map((b) => b.table))];
  const lines = tables.map((t) => `<div class="row"><span class="item-main"><span class="item-title">${esc(t)}</span></span><span class="item-value small">${rowsText(rowCount(t))} stay${rowCount(t) === 1 ? 's' : ''}</span></div>`).join('');
  return `<div class="sheet-head">${appIcon(i.spec)}<div><h2>Uninstall ${esc(i.spec.name)}?</h2><p>Only the interface is removed. Your data stays in your database, and other interfaces keep working.</p></div></div>
    <div class="card">${lines}</div>
    <div class="sheet-actions"><button class="btn" data-act="close-sheet">Cancel</button><button class="btn danger" data-act="confirm-uninstall">Uninstall</button></div>`;
}

function historySheet(s) {
  const vs = versions(s.id);
  const rows = vs.map((v, n) => ({ v, n: n + 1 })).reverse().map(({ v, n }) => `<div class="row"><span class="item-main"><span class="item-title">Version ${n}${n === vs.length ? ' · current' : ''}</span>
      <span class="item-sub">${esc(v.note)} · ${esc(new Date(v.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}</span></span>
      ${n === vs.length ? '' : `<button class="get" data-act="restore" data-vid="${v.id}" data-n="${n}">Restore</button>`}</div>`).join('');
  return `<div class="sheet-head"><div><h2>Version history</h2><p>Every change to this interface is kept. Your data is never part of a version.</p></div></div>
    <div class="card">${rows}</div>
    <div class="sheet-actions"><button class="btn" data-act="close-sheet">Done</button><button class="btn primary" data-act="undo" ${vs.length < 2 ? 'disabled' : ''}>Undo last change</button></div>`;
}

function keySheet() {
  const k = getKey();
  return `<div class="sheet-head"><div><h2>Claude API key</h2><p>Optional. With a key, the agent sessions use a live model. Without one they run scripted examples.</p></div></div>
    <form class="card" data-form="key"><label class="row field"><span class="field-label">Key</span><input name="key" type="password" placeholder="sk-ant-…" value="${esc(k)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label></form>
    <p class="hint">Stored only on this device, outside the database, so it is never in an export. Sent only to api.anthropic.com, with your table names and messages. Rows only when you allow a read in the agent chat (up to 25 at a time).</p>
    ${aiConsentRow()}
    <div class="sheet-actions"><button class="btn" data-act="${k ? 'key-clear' : 'close-sheet'}">${k ? 'Remove key' : 'Cancel'}</button><button class="btn primary" data-act="key-save">Save</button></div>`;
}

function restoreSheet(s) {
  const cur = currentSummary();
  const sum = s.summary;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return `<div class="sheet-head"><span class="app-icon" style="background:#d23f31">⚠️</span><div><h2>Replace all your data?</h2>
      <p>Everything on this device is replaced with <b>${esc(s.name)}</b>. This can't be merged or undone here.</p></div></div>
    <div class="card">
      <div class="row"><span class="item-main"><span class="item-title">From the file</span><span class="item-sub">${plural(sum.tables, 'table')} · ${rowsText(sum.rows)} · ${plural(sum.interfaces, 'interface')}</span></span></div>
      <div class="row"><span class="item-main"><span class="item-title">On this device now</span><span class="item-sub">${plural(cur.tables, 'table')} · ${rowsText(cur.rows)} · ${plural(cur.interfaces, 'interface')}</span></span></div>
    </div>
    <p class="hint">${sum.hasMeta ? '' : 'The file has no OneBase interfaces. Its tables will show in My Data and you can install interfaces over them. '}Your current database downloads as <b>${esc(s.backupName)}</b> before anything is replaced.</p>
    ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}
    <div class="sheet-actions"><button class="btn" data-act="close-sheet">Cancel</button><button class="btn danger" data-act="confirm-restore" ${s.busy ? 'disabled' : ''}>${s.busy ? 'Restoring…' : 'Back up and replace'}</button></div>`;
}

function currentSummary() {
  const tables = userTables();
  return { tables: tables.length, rows: tables.reduce((n, t) => n + rowCount(t), 0), interfaces: isSeeded() ? loadInterfaces().length : 0 };
}

// Edit sheet for one row of a list with edit: true. Typed values live in the sheet state so a re-render never loses them.
function editSheet(s) {
  const v = state.view;
  const iface = getIface(v.id);
  const m = iface ? editFields(iface, s.slot, s.row) : null;
  if (!m) return `<div class="sheet-head"><div><h2>Row not found</h2><p>It was removed already.</p></div></div><div class="sheet-actions"><button class="btn" data-act="close-sheet">Close</button></div>`;
  if (s.confirm) {
    const plan = s.plan;
    const lines = plan ? deleteSummary(plan).map((t) => `<div class="row"><span class="item-main"><span class="item-title">${esc(t)}</span></span></div>`).join('') : '';
    return `<div class="sheet-head"><span class="app-icon" style="background:#d23f31">🗑️</span><div><h2>Delete this row?</h2><p>It is removed from <b>${esc(m.table)}</b>. You can undo for a few seconds.</p></div></div>
      ${lines ? `<p class="hint linked-h">Also deletes</p><div class="card linked">${lines}</div>` : ''}
      ${plan && plan.blockedBy ? `<p class="error">${esc(plan.blockedBy)} Nothing will be deleted.</p>` : ''}
      ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}
      <div class="sheet-actions"><button class="btn" data-act="cancel-delete">Keep it</button><button class="btn danger" data-act="confirm-delete-row" ${plan && plan.blockedBy ? 'disabled' : ''}>Delete${plan && plan.total ? ` ${plan.total + 1} rows` : ''}</button></div>`;
  }
  const fieldRow = (f) => editFieldRow(f, s.values && f.key in s.values ? String(s.values[f.key]) : f.value);
  return `<div class="sheet-head"><div><h2>Edit ${esc(m.label)}</h2><p>Saved to <b>${esc(m.table)}</b>. Leave a field empty to clear it.</p></div></div>
    <form class="card form" id="edit-row-form" data-form="edit-row">${m.fields.map(fieldRow).join('')}</form>
    ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}
    <div class="sheet-actions"><button class="btn" data-act="close-sheet">Cancel</button><button class="btn primary" type="submit" form="edit-row-form">Save</button></div>
    <button class="btn wide danger-link" data-act="delete-row">Delete…</button>`;
}

function sheetHtml() {
  const s = state.sheet;
  if (!s) return '';
  if (s.kind === 'edit-row') {
    const fresh = s.fresh ? 'enter' : '';
    s.fresh = false;
    return `<div class="scrim ${fresh}" data-act="scrim"></div><div class="sheet edit ${fresh}" role="dialog" aria-label="Edit row"><div class="grabber"></div>${editSheet(s)}</div>`;
  }
  if (s.kind === 'act-confirm') {
    const fresh = s.fresh ? 'enter' : '';
    s.fresh = false;
    return `<div class="scrim ${fresh}" data-act="scrim"></div><div class="sheet edit ${fresh}" role="dialog" aria-label="${esc(s.label)}"><div class="grabber"></div>
      <div class="sheet-head"><div><h2>${esc(s.label)}?</h2><p>Are you sure?</p></div></div>
      ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}
      <div class="sheet-actions"><button class="btn" data-act="close-sheet">Cancel</button><button class="btn primary" data-act="act-confirm-go">${esc(s.label)}</button></div></div>`;
  }
  if (s.kind === 'children-confirm') {
    const fresh = s.fresh ? 'enter' : '';
    s.fresh = false;
    return `<div class="scrim ${fresh}" data-act="scrim"></div><div class="sheet edit ${fresh}" role="dialog" aria-label="Finish them too?"><div class="grabber"></div>
      <div class="sheet-head"><div><h2>${esc(openChildrenText(s.children))} Finish them too?</h2><p>Yes finishes them together with this one. Cancel finishes nothing.</p></div></div>
      <div class="sheet-actions"><button class="btn" data-act="close-sheet">Cancel</button><button class="btn primary" data-act="children-go">Yes</button></div></div>`;
  }
  if (s.kind === 'feedback') {
    const fresh = s.fresh ? 'enter' : '';
    s.fresh = false;
    return `<div class="scrim ${fresh}" data-act="scrim"></div><div class="sheet edit fb ${fresh}" role="dialog" aria-label="Send feedback"><div class="grabber"></div>${feedbackSheet(s)}</div>`;
  }
  if (s.kind === 'fb-consent') {
    const fresh = s.fresh ? 'enter' : '';
    s.fresh = false;
    return `<div class="scrim ${fresh}" data-act="scrim"></div><div class="sheet edit fb ${fresh}" role="dialog" aria-label="Send feedback to the inbox?"><div class="grabber"></div>${consentSheet()}</div>`;
  }
  if (s.kind === 'ai-consent') {
    const fresh = s.fresh ? 'enter' : '';
    s.fresh = false;
    return `<div class="scrim ${fresh}" data-act="scrim"></div><div class="sheet edit fb ai-consent ${fresh}" role="dialog" aria-modal="true" aria-labelledby="ai-consent-h" aria-describedby="ai-consent-b" tabindex="-1"><div class="grabber"></div>${aiConsentSheet()}</div>`;
  }
  if (s.kind === 'import-src' || s.kind === 'import' || s.kind === 'import-history' || s.kind === 'import-photo') {
    const fresh = s.fresh ? 'enter' : '';
    s.fresh = false;
    const body = s.kind === 'import-src' ? importSrcSheet(s) : s.kind === 'import' ? importMapSheet(s) : s.kind === 'import-photo' ? importPhotoSheet(s) : importHistorySheet(s);
    return `<div class="scrim ${fresh}" data-act="scrim"></div><div class="sheet edit import ${fresh}" role="dialog" aria-label="Import data"><div class="grabber"></div>${body}</div>`;
  }
  if (s.kind === 'look') {
    const fresh = s.fresh ? 'enter' : '';
    s.fresh = false;
    // A clear scrim: the app behind stays fully visible to preview the look. It has no tap target, so a stray tap can't cancel.
    return `<div class="scrim clear ${fresh}"></div><div class="sheet look-panel ${fresh}" role="dialog" aria-label="App look"><div class="grabber"></div>${lookSheet(s)}</div>`;
  }
  if (s.kind === 'drawer') {
    const fresh = s.fresh ? 'enter' : '';
    s.fresh = false;
    return `<div class="scrim ${fresh}" data-act="scrim"></div><aside class="drawer ${fresh}" role="dialog" aria-label="OneBase menu">${drawerSheet(s)}</aside>`;
  }
  if (s.kind === 'agent-chat') {
    const fresh = s.fresh ? 'enter' : '';
    s.fresh = false;
    return `<div class="scrim ${fresh}" data-act="scrim"></div><div class="sheet agent-chat ${fresh}" role="dialog" aria-modal="true" aria-labelledby="agent-chat-h"><div class="grabber"></div>${agentChatSheet()}</div>`;
  }
  if (s.kind === 'agent') {
    const fresh = s.fresh ? 'enter' : '';
    s.fresh = false;
    return `<div class="scrim light ${fresh}" data-act="scrim"></div><div class="sheet tall ${fresh}" role="dialog" aria-label="Edit with agent">${agentSheet(s)}</div>`;
  }
  const body = s.kind === 'bind' ? bindSheet(s) : s.kind === 'menu' ? menuSheet(s) : s.kind === 'uninstall' ? uninstallSheet(s)
    : s.kind === 'history' ? historySheet(s) : s.kind === 'key' ? keySheet() : s.kind === 'restore' ? restoreSheet(s) : s.kind === 'drafts' ? draftsSheet(s) : '';
  const fresh = s.fresh ? 'enter' : '';
  s.fresh = false;
  return `<div class="scrim ${fresh}" data-act="scrim"></div><div class="sheet ${fresh}" role="dialog"><div class="grabber"></div>${body}</div>`;
}

// ---------- render ----------

let lastKey = '';
let skipLogKeep = false;
let lastChatKey = null;
let forceBottom = false;
let pendingFocus = null;
let focusFab = false; // after the agent sheet closes, focus goes back to the button that opened it
let agentFocus = null; // a selector to focus after the next render (a new consent card's Allow button)
const chatScroller = () => $app.querySelector('.scroll.chat');
const gap = (el) => el.scrollHeight - el.scrollTop - el.clientHeight;
// The chat box grows to about 8 lines (22px line height, 8px padding top and bottom), then scrolls.
const CHAT_MAX_PX = 8 * 22 + 16;
function autosize(ta) {
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(ta.scrollHeight, CHAT_MAX_PX)}px`;
}
function syncComposer(form) {
  const ta = form.querySelector('textarea');
  const has = ta.value.length > 0;
  const clear = form.querySelector('.clear');
  if (clear) clear.hidden = !has;
  const send = form.querySelector('.send:not(.stop)');
  if (send) send.disabled = !ta.value.trim();
  autosize(ta);
}
function updateToLatest() {
  const sc = chatScroller();
  const b = $app.querySelector('.to-latest');
  if (sc && b) b.hidden = gap(sc) <= 200;
}
function scrollChatBottom() {
  const sc = chatScroller();
  if (sc) { sc.scrollTop = sc.scrollHeight; updateToLatest(); }
}
const chatId = () => (state.sheet && state.sheet.kind === 'agent' ? state.sheet.id : state.sheet && state.sheet.kind === 'agent-chat' ? 'agent' : state.view && state.view.type === 'new' ? 'new' : null);

function render() {
  // The undo only lives while the interface it came from is open.
  if (state.undo && (state.block || !state.view || state.view.type !== 'iface' || state.view.id !== state.undo.ifaceId)) dropUndo();
  if (state.block) {
    $app.innerHTML = blockScreen();
    applyLook();
    $app.classList.remove('has-fnav');
    lastKey = '';
    return;
  }
  const v = state.view;
  const key = v ? `${v.type}:${v.id || ''}:${v.stack ? v.stack[v.stack.length - 1] : ''}` : `tab:${state.tab}`;
  const old = $app.querySelector('.scroll:not(.chat)');
  const keep = old && key === lastKey ? old.scrollTop : 0;
  const oldChat = chatScroller();
  const prev = oldChat ? { top: oldChat.scrollTop, near: gap(oldChat) < 80 } : null;
  const ae = document.activeElement;
  let refocus = pendingFocus;
  pendingFocus = null;
  if (!refocus && ae && ae.matches && ae.matches('textarea[name="msg"]') && ae.form) {
    refocus = { id: ae.form.dataset.chat, start: ae.selectionStart, end: ae.selectionEnd };
  }
  // Values the person changed in the log sheet survive a re-render of the same screen (a submit
  // re-renders with fresh values from the row just saved).
  let logKeep = null;
  const logForm = key === lastKey && !skipLogKeep ? $app.querySelector('form.log-form') : null;
  skipLogKeep = false;
  if (logForm) {
    logKeep = { ref: logForm.dataset.form, vals: {} };
    logForm.querySelectorAll('input[name]').forEach((i) => { if (i.value !== i.defaultValue || i.dataset.touched) logKeep.vals[i.name] = i.value; });
  }
  const lookSheetEl = state.sheet && state.sheet.kind === 'look' ? $app.querySelector('.look-scroll') : null;
  const lookTop = lookSheetEl ? lookSheetEl.scrollTop : 0;
  const chipScroll = {};
  $app.querySelectorAll('[data-chips]').forEach((el) => { chipScroll[el.dataset.chips] = el.scrollLeft; });
  let body;
  if (v && v.type === 'iface') body = ifaceScreen();
  else if (v && v.type === 'new') body = newScreen();
  else body = (state.tab === 'home' ? homeScreen() : state.tab === 'market' ? marketScreen() : dataScreen()) + tabbar();
  const immersive = !!(state.view && state.view.type === 'iface');
  $app.innerHTML = (immersive ? '' : topbar()) + body + sheetHtml() + (state.toast ? `<div class="toast">${esc(state.toast)}</div>` : '') + undoHtml();
  applyLook();
  if (state.sheet && state.sheet.kind === 'look') {
    const ls = $app.querySelector('.look-scroll');
    if (ls) ls.scrollTop = lookTop;
    if (state.sheet.focus) { const f = $app.querySelector(state.sheet.focus); if (f) f.focus({ preventScroll: true }); state.sheet.focus = null; }
  }
  $app.classList.toggle('has-fnav', !!$app.querySelector(':scope > .fnav'));
  const sc = $app.querySelector('.scroll:not(.chat)');
  if (sc) sc.scrollTop = keep;
  if (logKeep) {
    const f = $app.querySelector(`form.log-form[data-form="${CSS.escape(logKeep.ref)}"]`);
    if (f) for (const [n, val] of Object.entries(logKeep.vals)) {
      const i = f.querySelector(`input[name="${CSS.escape(n)}"]`);
      if (!i) continue;
      i.value = val;
      if (i.type === 'hidden') { const sw = i.parentElement.querySelector('.switch'); if (sw) { sw.classList.toggle('on', val === '1'); sw.setAttribute('aria-checked', String(val === '1')); } }
    }
  }
  if (key === lastKey) $app.querySelectorAll('[data-chips]').forEach((el) => { if (chipScroll[el.dataset.chips]) el.scrollLeft = chipScroll[el.dataset.chips]; });
  const chat = chatScroller();
  const ck = chatId();
  if (chat) {
    if (forceBottom || !prev || lastChatKey !== ck || prev.near) chat.scrollTop = chat.scrollHeight;
    else chat.scrollTop = prev.top;
  }
  forceBottom = false;
  lastChatKey = chat ? ck : null;
  const ta = $app.querySelector('textarea[name="msg"]');
  if (ta) {
    syncComposer(ta.form);
    if (refocus && refocus.id === ck) {
      ta.focus({ preventScroll: true });
      const n = ta.value.length;
      const has = typeof refocus.start === 'number';
      ta.setSelectionRange(has ? Math.min(refocus.start, n) : n, has ? Math.min(refocus.end, n) : n);
    }
  }
  if (state.sheet && state.sheet.kind === 'feedback' && state.sheet.focusNote) {
    state.sheet.focusNote = false;
    const fbn = $app.querySelector('textarea[name="fbnote"]');
    if (fbn) fbn.focus({ preventScroll: true });
  }
  if (state.sheet && state.sheet.kind === 'ai-consent' && state.sheet.focusIn) {
    state.sheet.focusIn = false;
    const d = $app.querySelector('.sheet.ai-consent');
    if (d) d.focus({ preventScroll: true });
  } else if (state.sheet && state.sheet.kind === 'agent-chat' && state.sheet.focusIn) {
    state.sheet.focusIn = false;
    const c = $app.querySelector('.agent-chat-close');
    if (c) c.focus({ preventScroll: true });
  } else if (focusFab && !state.sheet) {
    const fab = $app.querySelector('.agent-fab');
    if (fab) fab.focus({ preventScroll: true });
  }
  focusFab = false;
  if (agentFocus) {
    const el = $app.querySelector(agentFocus);
    agentFocus = null;
    if (el) el.focus({ preventScroll: true });
  }
  updateToLatest();
  lastKey = key;
  $app.querySelectorAll('form[data-form]').forEach(syncFormWhen);
  syncUi();
  syncTimers();
}

// ---------- timers (phase 2a section B2) ----------
// One shared 1 s interval updates the text of every [data-timer] on screen in place (never a render()), so what the
// person is typing is left alone. It starts when a render puts a timer on screen and stops itself when none is left.
// A countdown asks for a Screen Wake Lock while it runs and the page is visible, and buzzes once when it reaches 0.
let timerIv = null;
const firedTimers = new Set(); // "<timer>|<start>" of countdowns that already buzzed (a re-render keeps the memory)
let wakeSentinel = null, wakeBusy = false, wakeWant = false;
function setWake(want) {
  wakeWant = want;
  try {
    if (want) {
      if (wakeSentinel || wakeBusy || !navigator.wakeLock) return;
      wakeBusy = true;
      navigator.wakeLock.request('screen').then((sentinel) => {
        wakeBusy = false;
        if (!wakeWant) { sentinel.release().catch(() => {}); return; }
        wakeSentinel = sentinel;
        sentinel.addEventListener('release', () => { if (wakeSentinel === sentinel) wakeSentinel = null; });
      }).catch(() => { wakeBusy = false; });
    } else if (wakeSentinel) {
      const sentinel = wakeSentinel;
      wakeSentinel = null;
      sentinel.release().catch(() => {});
    }
  } catch { wakeBusy = false; /* no wake lock here: nothing to do */ }
}
function tickTimers() {
  const els = $app.querySelectorAll('[data-timer]');
  if (!els.length) { stopTimers(); return; }
  const now = Date.now();
  let running = false;
  els.forEach((el) => {
    const down = el.dataset.timer === 'down';
    const view = timerView({ from: el.dataset.from, seconds: down ? Number(el.dataset.seconds) : undefined, nowMs: now });
    const out = el.querySelector('.ttimer-val') || el;
    if (out.textContent !== view.text) out.textContent = view.text;
    if (el.classList.contains('ttimer')) { el.classList.remove('idle', 'run', 'done'); el.classList.add(view.state); }
    if (!down) return;
    if (view.state === 'run') running = true;
    const key = `${el.dataset.tid}|${el.dataset.from}`;
    if (view.state === 'done') {
      if (el.dataset.done !== '1') {
        el.dataset.done = '1';
        if (!firedTimers.has(key)) { try { navigator.vibrate?.(200); } catch { /* not supported */ } }
      }
      firedTimers.add(key);
    } else delete el.dataset.done;
  });
  setWake(running && document.visibilityState === 'visible');
}
function stopTimers() {
  if (timerIv !== null) { clearInterval(timerIv); timerIv = null; }
  setWake(false);
}
function syncTimers() {
  if (!$app.querySelector('[data-timer]')) { stopTimers(); return; }
  if (timerIv === null) timerIv = setInterval(tickTimers, 1000);
  tickTimers();
}
document.addEventListener('visibilitychange', () => { if (timerIv !== null) tickTimers(); });

function currentChat() {
  const v = state.view;
  if (state.sheet && state.sheet.kind === 'agent') { const i = getIface(state.sheet.id); return i ? i.chat : []; }
  return v && v.type === 'new' ? v.chat : [];
}

async function copyText(text) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch { /* fall back below */ }
  if (!ok) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
  }
  toast(ok ? 'Copied' : 'Couldn\'t copy');
  // Show it without a full render, so a text selection in the chat is left alone.
  let t = $app.querySelector('.toast:not(.undo)');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; $app.appendChild(t); }
  t.textContent = state.toast;
}

// ---- undo toast: "Deleted · Undo" for a few seconds after a delete. The captured rows live only here
// (in memory), so leaving the interface or reloading drops the undo. ----
const UNDO_MS = 8000;
let undoTimer;
function dropUndo() {
  clearTimeout(undoTimer);
  undoTimer = null;
  if (!state.undo) return;
  state.undo = null;
  const t = $app.querySelector('.toast.undo');
  if (t) t.remove();
}
// Show the undo toast for rows just deleted (the `captured` rows from deleteRows(...).rows).
function showUndo(captured, label = 'Deleted') {
  clearTimeout(undoTimer);
  state.undo = { captured, label, ifaceId: state.view && state.view.type === 'iface' ? state.view.id : null };
  undoTimer = setTimeout(dropUndo, UNDO_MS);
}
const undoHtml = () => (state.undo ? `<div class="toast undo" role="status"><span>${esc(state.undo.label)}</span><span class="undo-dot" aria-hidden="true">·</span><button type="button" class="undo-btn" data-act="undo-delete">Undo</button></div>`
  : state.importUndo ? `<div class="toast undo" role="status"><span>${esc(state.importUndo.label)}</span>${state.importUndo.id ? `<span class="undo-dot" aria-hidden="true">·</span><button type="button" class="undo-btn" data-act="undo-import">Undo</button>` : ''}</div>` : '');

let toastTimer;
function toast(text) {
  state.toast = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { state.toast = null; const t = $app.querySelector('.toast:not(.undo)'); if (t) t.remove(); }, 2600);
}
// After a save lands: update the toast in place. A full render here (it comes ~400 ms after the tap)
// would wipe whatever the person has started typing for the next entry. On failure, render: the
// save-error banner needs it.
function savedToast(ok, text) {
  if (!ok) { state.toast = null; render(); return; }
  toast(text);
  let t = $app.querySelector('.toast:not(.undo)');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; $app.appendChild(t); }
  t.textContent = state.toast;
}

// ---------- import (0.8.0, story S1): CSV, TSV or JSON into an app's table ----------
// Flow: source sheet (file or paste) -> read on the device (js/import.js) -> a saved mapping goes straight in, otherwise
// the "How should we read this?" sheet opens with the device's guess, which the AI refines when it is available and
// the person has agreed (consent gate, then a separate tap for sample rows). The fixed loader (js/import-store.js)
// writes the rows. Every import is in the history with an Undo.
let pendingImport = null; // a parsed file waiting for the app being built from it ("New app from this file")
const IMPORT_UNDO_MS = 10000;
let importUndoTimer;
function dropImportUndo() {
  clearTimeout(importUndoTimer);
  importUndoTimer = null;
  if (!state.importUndo) return;
  state.importUndo = null;
  const t = $app.querySelector('.toast.undo');
  if (t) t.remove();
}
function showImportUndo(label, id) {
  dropUndo();
  clearTimeout(importUndoTimer);
  state.importUndo = { label, id };
  importUndoTimer = setTimeout(dropImportUndo, IMPORT_UNDO_MS);
}
const dupText = (n) => `${n} duplicate${n === 1 ? '' : 's'}`;

function openImportSource(iface = null) {
  if (!isWritable()) { toast('OneBase is open in another tab'); return; }
  dropImportUndo(); // its Undo would sit on top of the sheet
  state.sheet = { kind: 'import-src', fresh: true, iface, text: '', error: null };
  render();
}

function importSrcSheet(s) {
  const app = s.iface ? getIface(s.iface) : null;
  return `<div class="sheet-head"><div><h2>Import data</h2><p>${app ? `Into ${esc(app.spec.name)}, or another app if the columns fit better. ` : ''}A CSV, TSV or JSON file. It is read on this device.</p></div></div>
    <label class="btn wide primary file-btn">Choose a file…<input type="file" accept=".csv,.tsv,.json,text/csv,application/json" data-change="import-file" hidden></label>
    <div class="imp-photo-pick"><label class="btn wide file-btn">Take a photo<input type="file" accept="image/*" capture="environment" data-change="import-photo" hidden></label>
    <label class="btn wide file-btn">Choose a photo…<input type="file" accept="image/*" data-change="import-photo" hidden></label></div>
    <div class="card"><label class="row paste"><textarea name="paste" rows="5" data-input="import-paste" placeholder="…or paste CSV, TSV or JSON here" autocapitalize="off" autocomplete="off" spellcheck="false">${esc(s.text || '')}</textarea></label></div>
    ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}
    <p class="hint">Up to 10 MB or 50,000 rows. Rows already in the table are skipped, and every import can be undone. A photo of a receipt or a handwritten log is read by the AI, and you are asked before it is sent.</p>
    <div class="sheet-actions"><button class="btn" data-act="import-history">History</button><button class="btn primary" data-act="import-paste-go" ${(s.text || '').trim() ? '' : 'disabled'}>Read pasted text</button></div>`;
}

async function pickImportFile(input) {
  const file = input.files && input.files[0];
  input.value = '';
  const s = state.sheet;
  if (!file || !s || s.kind !== 'import-src') return;
  if (file.size > MAX_BYTES) { s.error = sizeMessage(file.size); render(); return; }
  let text;
  try {
    const buf = await file.arrayBuffer();
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
  } catch { s.error = 'Couldn\'t read that file.'; render(); return; }
  startImport(text, { name: file.name, kind: 'file', preferIface: s.iface });
}

function startImport(text, { name, kind, preferIface = null }) {
  const s = state.sheet;
  const r = parseSource(text, { name });
  if (!r.ok) { if (s && s.kind === 'import-src') { s.error = r.error; render(); } return; }
  beginImport({ parsed: { headers: r.headers, rows: r.rows, format: r.format }, source: { name, kind }, preferIface });
}

const blankMapping = (t, headers) => ({ target: { interfaceId: t.interfaceId, table: t.table }, columns: Object.fromEntries(headers.map((h) => [h, null])) });
function guessFor(parsed, cols, targets, { preferIface = null, preferKey = null, fmt }) {
  const pool = preferKey ? targets : preferIface ? targets.filter((t) => t.interfaceId === preferIface) : targets;
  let g = guessMapping(parsed.headers, cols, pool, { prefer: preferKey, defaultDateFormat: fmt });
  if (!g.mapping && !preferKey && pool.length !== targets.length) g = guessMapping(parsed.headers, cols, targets, { defaultDateFormat: fmt });
  if (g.mapping) return { mapping: g.mapping, guessed: true };
  const t = preferKey ? targets.find((x) => targetKey(x) === preferKey) : pool[0] || targets[0];
  return { mapping: t ? blankMapping(t, parsed.headers) : null, guessed: false };
}

function finishImport(r) {
  const label = `Imported ${r.added}, skipped ${dupText(r.duplicates)}${r.badCells ? ` · ${r.badCells} cell${r.badCells === 1 ? '' : 's'} left empty` : ''}`;
  showImportUndo(label, r.added ? r.importId : null);
  render();
  r.saved.then((ok) => { if (ok) requestPersistence(); else render(); });
}

function beginImport({ parsed, source, preferIface = null, preferKey = null, aiCalls = [] }) {
  const targets = importTargets();
  const cols = inferColumns(parsed.headers, parsed.rows);
  const fmt = localeDateFormat(navigator.language || '');
  const photo = source.kind === 'photo';
  // The same columns into the same place as before: straight in, with an Undo toast and no questions.
  // Not for a photo: what the AI read from it is always shown first.
  const saved = !photo && targets.length ? findSavedMapping(parsed.headers, targets, { iface: preferIface }) : null;
  if (saved) {
    try {
      const r = runImport({ parsed, mapping: saved.mapping, source, targets, mappingId: saved.id });
      state.sheet = null;
      finishImport(r);
      return;
    } catch (e) { console.error('saved mapping failed, asking again', e); }
  }
  const g = guessFor(parsed, cols, targets, { preferIface, preferKey, fmt });
  state.sheet = { kind: 'import', fresh: !(state.sheet && (state.sheet.kind === 'import-src' || state.sheet.kind === 'import-photo')), source, parsed, cols, targets, fmt, preferIface, mapping: g.mapping, guessed: g.guessed, ai: { status: 'idle' }, sampleChoice: null, aiCalls: [...aiCalls], follow: '', error: null, ctl: null };
  render();
  if (!photo) importAskAi(); // a photo's columns are the table's own: no second AI question
}

const curTarget = (s) => (s.mapping ? s.targets.find((t) => t.interfaceId === s.mapping.target.interfaceId && t.table === s.mapping.target.table) : null);
const targetLabel = (t) => `${t.name} · ${t.table}`;

function importMapSheet(s) {
  const t = curTarget(s);
  const mapped = s.mapping ? Object.values(s.mapping.columns).filter(Boolean).length : 0;
  const n = s.parsed.rows.length;
  const a = s.ai || {};
  const sample = sampleRows(s.parsed.rows).length;
  let line = '';
  if (a.status === 'thinking') line = 'Asking the AI to read it…';
  else if (a.status === 'done') line = 'The AI refined this guess. Check it, then import.';
  else if (a.status === 'failed') line = a.text;
  else if (a.status === 'declined') line = 'Nothing was sent. This is the guess made on your device.';
  else if (s.source.kind === 'photo') line = 'Read from your photo by the AI. Check the rows and the columns, then import.';
  else if (s.guessed) line = 'Matched on your device from the column names.';
  else line = 'No good match yet. Pick the columns yourself, or make a new app from this file.';
  const ask = a.status === 'ask-samples'
    ? `<div class="card imp-ask" role="group" aria-label="Sample rows"><p><b>Send ${sample === SAMPLE_ROWS ? SAMPLE_ROWS : sample} sample row${sample === 1 ? '' : 's'} to help the AI read this file?</b></p>
        <p class="hint">The AI gets your column names and your apps' table names either way. Sample rows are the first ${sample === 1 ? 'row' : `${sample} rows`} of the file. Never the whole file.</p>
        <div class="sheet-actions"><button class="btn" data-act="import-samples-no">Just column names</button><button class="btn primary" data-act="import-samples-yes">Yes</button></div></div>` : '';
  const costAsk = a.status === 'ask-cost'
    ? `<div class="card imp-ask" role="group" aria-label="AI cost"><p><b>This import may cost about ${esc(formatCost(a.estimate))}. Continue?</b></p>
        <p class="hint">${a.free ? 'It comes out of this device\'s free AI for the month.' : 'It is billed to your API key.'} The device's own guess is free.</p>
        <div class="sheet-actions"><button class="btn" data-act="import-cost-no">Use the device's guess</button><button class="btn primary" data-act="import-cost-yes">Continue</button></div></div>` : '';
  const targetOpts = s.targets.map((x) => `<option value="${esc(targetKey(x))}" ${t && targetKey(x) === targetKey(t) ? 'selected' : ''}>${esc(targetLabel(x))}</option>`).join('');
  const colRows = t ? s.parsed.headers.map((h, i) => {
    const m = s.mapping.columns[h];
    const c = s.cols[i];
    const first = s.parsed.rows.find((r) => r[i] !== null && r[i] !== '');
    const eg = first ? String(first[i]).slice(0, 22) : '';
    const opts = `<option value="">Skip</option>${t.columns.map((x) => `<option value="${esc(x.name)}" ${m && m.to === x.name ? 'selected' : ''}>${esc(x.name)} (${esc(x.kind)})</option>`).join('')}`;
    const fmt = m && m.as === 'date' ? `<label class="row field imp-fmt"><span class="field-label">Dates are</span><select data-change="import-fmt" data-i="${i}" aria-label="Date order for ${esc(h)}">${DATE_FORMATS.map((f) => `<option value="${f}" ${m.dateFormat === f ? 'selected' : ''}>${esc(DATE_FORMAT_LABEL[f])}</option>`).join('')}</select></label>` : '';
    return `<div class="imp-col"><label class="row field"><span class="field-label"><span>${esc(h)}</span><small>${esc(c.type)}${eg ? ` · ${esc(eg)}` : ''}</small></span><select data-change="import-col" data-i="${i}" aria-label="${esc(h)} goes to">${opts}</select></label>${fmt}</div>`;
  }).join('') : '';
  const rowsPreview = s.source.kind === 'photo' ? `<div class="card imp-preview" aria-label="Rows read from the photo">${s.parsed.rows.slice(0, 5).map((r) => `<div class="row"><span class="item-main"><span class="item-sub">${esc(r.map((c) => (c === null ? '–' : String(c))).join(' · ').slice(0, 160))}</span></span></div>`).join('')}${n > 5 ? `<p class="hint">…and ${n - 5} more.</p>` : ''}</div>` : '';
  const follow = importAiPath() && s.source.kind !== 'photo' ? `<form class="imp-follow" data-form="import-follow"><input type="text" name="note" data-input="import-follow" value="${esc(s.follow || '')}" maxlength="300" placeholder="Ask the agent, e.g. the date column is day/month" autocomplete="off" autocapitalize="off" aria-label="Ask the agent about this file"><button class="btn small" type="submit" ${a.status === 'thinking' ? 'disabled' : ''}>Ask</button></form>` : '';
  return `<div class="sheet-head"><div><h2>How should we read this?</h2><p>${esc(s.source.name)} · ${rowsText(n)} · ${s.parsed.headers.length} columns</p></div></div>
    <p class="hint imp-ai" role="status">${esc(line)}</p>
    ${ask}${costAsk}
    ${rowsPreview}
    ${s.targets.length ? `<div class="card"><label class="row field"><span class="field-label">Into</span><select data-change="import-target" aria-label="Which table">${targetOpts}<option value="__new__">New app from this file…</option></select></label></div>` : '<p class="hint">None of your apps can take new rows yet.</p>'}
    ${t ? `<div class="card imp-cols">${colRows}</div>` : ''}
    ${follow}
    ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}
    <div class="sheet-actions">${s.targets.length ? '<button class="btn" data-act="import-history">History</button>' : '<button class="btn" data-act="close-sheet">Cancel</button>'}${t ? `<button class="btn primary" data-act="import-confirm" ${mapped ? '' : 'disabled'}>Import ${rowsText(n)}</button>` : '<button class="btn primary" data-act="import-new-app">New app from this file</button>'}</div>`;
}

function importChange(c, el) {
  const s = state.sheet;
  if (!s || s.kind !== 'import') return;
  if (c === 'import-target') {
    if (el.value === '__new__') { importNewApp(); return; }
    const g = guessFor(s.parsed, s.cols, s.targets, { preferKey: el.value, fmt: s.fmt });
    s.mapping = g.mapping; s.guessed = g.guessed; s.ai = { status: 'idle' };
  } else if (c === 'import-col') {
    const i = Number(el.dataset.i);
    s.mapping = setColumn(s.mapping, s.parsed.headers[i], el.value, curTarget(s), { dateFormat: s.cols[i].dateFormat || s.fmt });
  } else if (c === 'import-fmt') {
    const h = s.parsed.headers[Number(el.dataset.i)];
    const m = s.mapping.columns[h];
    if (m) s.mapping = { ...s.mapping, columns: { ...s.mapping.columns, [h]: { ...m, dateFormat: el.value } } };
  }
  s.error = null;
  render();
}

// Ask the AI to refine the mapping. Order: AI available? -> the one-time consent -> the per-import tap for sample rows
// -> the request. A follow-up question (note) asks again with the same limits and the choice already made.
async function importAskAi(note = '', { costOk = false } = {}) {
  const s = state.sheet;
  if (!s || s.kind !== 'import' || !s.mapping) return;
  const path = importAiPath();
  if (!path) { s.ai = { status: 'idle' }; return; }
  if (!(await ensureAiConsent())) { if (state.sheet === s) { s.ai = { status: 'declined' }; render(); } return; }
  if (state.sheet !== s) return;
  if (s.sampleChoice === null && s.parsed.rows.length) { s.ai = { status: 'ask-samples', note }; render(); return; }
  const request = buildMapRequest({ parsed: s.parsed, cols: s.cols, targets: s.targets, sendSamples: s.sampleChoice === true, note, current: note ? s.mapping : null, prefer: targetKey(s.mapping.target) });
  // L11: a call that would cost more than 2 cents asks first. (The device's remaining free AI is only known to the server, so
  // the "more than a third of what is left" rule has nothing to read yet: remainingFreeUsd stays null.)
  const est = estimateMapCost(request, { path });
  if (!costOk && needsCostConfirm({ estimateUsd: est.usd, remainingFreeUsd: null })) { s.ai = { status: 'ask-cost', note, estimate: est.usd, free: path === 'free' }; render(); return; }
  s.ai = { status: 'thinking' };
  s.ctl = new AbortController();
  render();
  try {
    let usage = null;
    const out = await askMapping(request, { path, signal: s.ctl.signal, onUsage: (u) => { usage = u; } });
    if (usage) noteAiCall(s, { kind: 'map', path, model: est.model, usage });
    if (state.sheet !== s) return;
    const v = validateMapping(fillDateFormats(out.mapping, s.cols, s.fmt), s.parsed.headers, s.targets);
    if (v.ok) { s.mapping = v.mapping; s.guessed = true; s.ai = { status: 'done' }; }
    else s.ai = { status: 'failed', text: 'The AI\'s answer didn\'t fit your tables, so this is still the guess made on your device.' };
  } catch (e) {
    if (state.sheet !== s || (e && e.name === 'AbortError')) return;
    s.ai = { status: 'failed', text: `${(e && e.message) || 'The AI couldn\'t be reached.'} This is the guess made on your device.` };
  }
  render();
}

// Remember what an AI call cost, on this device only (js/import-store.js importStats). Never blocks the import.
function noteAiCall(s, { kind, path, model, usage }) {
  try {
    if (!isWritable()) return;
    s.aiCalls.push(recordImportAi({ kind, path, model, usage, costUsd: costUsd(model, usage.input_tokens, usage.output_tokens) }));
  } catch (e) { console.error('import metrics', e); }
}

function importCost(yes) {
  const s = state.sheet;
  if (!s || s.kind !== 'import' || s.ai.status !== 'ask-cost') return;
  const note = s.ai.note || '';
  if (yes) importAskAi(note, { costOk: true });
  else { s.ai = { status: 'declined' }; render(); }
}

function importSamples(choice) {
  const s = state.sheet;
  if (!s || s.kind !== 'import' || s.ai.status !== 'ask-samples') return;
  const note = s.ai.note || '';
  s.sampleChoice = choice;
  importAskAi(note);
}

// "New app from this file": the builder gets a description made from the column names and types, and it is sent
// straight away (0.9.0; the same path as typing it and tapping send, so the one-time AI disclosure and the free /
// own-key choice apply as usual). The file waits in memory. When the app is installed, the import sheet opens on its table.
function importNewApp() {
  const s = state.sheet;
  if (!s || s.kind !== 'import') return;
  if (s.ctl) s.ctl.abort();
  pendingImport = { parsed: s.parsed, source: s.source, viewId: null };
  const text = describeForBuilder(s.source.name, s.cols);
  state.sheet = null;
  actions.new();
  pendingImport.viewId = state.view.id;
  state.drafts.new = '';
  sendNew(text);
}

function importConfirm() {
  const s = state.sheet;
  if (!s || s.kind !== 'import' || !s.mapping) return;
  if (!isWritable()) { toast('OneBase is open in another tab'); return; }
  try {
    const r = runImport({ parsed: s.parsed, mapping: s.mapping, source: s.source, targets: s.targets, save: true, aiCalls: s.aiCalls });
    if (s.ctl) s.ctl.abort();
    state.sheet = null;
    finishImport(r);
  } catch (e) { s.error = e.message; render(); }
}

// ---------- share to OneBase (0.9.0, L6): Android's share sheet -> the import sheet ----------
// The service worker caught the share (sw.js, js/share-core.js) and sent the app to ./?share=1. Photos go to the photo path
// (with its per-send tap), files and text to the usual reader. Nothing is sent anywhere by this step.
const SHARE_MESSAGES = {
  link: 'That is a link. OneBase can\'t open links yet. Share a CSV, TSV, JSON or text file, pasted text, or a photo.',
  unsupported: 'OneBase reads CSV, TSV, JSON and text files, and photos. That file isn\'t one of those.',
  empty: 'Nothing was shared.',
};
async function handleShareLanding() {
  let flag = null;
  try {
    const u = new URL(location.href);
    flag = u.searchParams.get('share');
    if (flag === null) return false;
    u.searchParams.delete('share');
    history.replaceState(null, '', `${u.pathname}${u.search}${u.hash}`);
  } catch { return false; }
  if (flag !== '1') { toast('Couldn\'t read what was shared.'); render(); return true; }
  if (!isWritable()) { toast('OneBase is open in another tab'); render(); return true; }
  let rec = null;
  try { rec = await globalThis.OneBaseShare.takeShare(); } catch (e) { console.error('share', e); }
  if (!rec) { toast('Couldn\'t read what was shared.'); render(); return true; }
  const pick = globalThis.OneBaseShare.classifyShare(rec);
  if (pick.kind === 'none') { toast(SHARE_MESSAGES[pick.why] || SHARE_MESSAGES.unsupported); render(); return true; }
  openImportSource();
  if (pick.kind === 'photo') { openPhoto(pick.file.blob.type ? pick.file.blob : new Blob([pick.file.blob], { type: pick.file.type || 'image/jpeg' })); return true; }
  if (pick.kind === 'file') {
    if (pick.file.size > MAX_BYTES) { state.sheet.error = sizeMessage(pick.file.size); render(); return true; }
    let text;
    try {
      const buf = await pick.file.blob.arrayBuffer();
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
    } catch { state.sheet.error = 'Couldn\'t read that file.'; render(); return true; }
    startImport(text, { name: pick.file.name || 'Shared file', kind: 'file' });
    return true;
  }
  startImport(pick.text, { name: pick.name, kind: 'paste' });
  return true;
}

// ---------- photo import (0.9.0, L5): a photo of a receipt or a handwritten log, read by the AI into rows ----------
// Flow: pick or take a photo -> shrunk on the device (js/import-photo.js; EXIF gone) -> a sheet with the photo, the table it
// should go into and "Send this photo to the AI to read it?" (asked EVERY time, after the one-time disclosure) -> the rows come
// back as data, checked against the table's columns -> the usual "How should we read this?" confirm, duplicates and Undo.
const photoName = () => `Photo ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
function dropPhotoPreview(s) {
  if (s && s.previewUrl) { try { URL.revokeObjectURL(s.previewUrl); } catch { /* gone */ } s.previewUrl = null; }
}

async function pickImportPhoto(input) {
  const file = input.files && input.files[0];
  input.value = '';
  const s = state.sheet;
  if (!file || !s || s.kind !== 'import-src') return;
  openPhoto(file, { iface: s.iface });
}

// Also the way in for a photo shared to OneBase (js/app.js openShared). Shows the sheet at once, with the photo being prepared.
async function openPhoto(file, { iface = null } = {}) {
  const back = state.sheet && state.sheet.kind === 'import-src' ? state.sheet : null;
  const fail = (msg) => {
    if (back && state.sheet === ps) { back.error = msg; back.fresh = false; state.sheet = back; } else toast(msg);
    render();
  };
  if (!importAiPath()) {
    if (back) { back.error = 'Reading a photo needs AI. Add your own key in the key settings, or turn free AI on.'; render(); } else toast('Reading a photo needs AI. Add your own key in the key settings.');
    return;
  }
  const targets = importTargets();
  const ps = { kind: 'import-photo', fresh: !back, iface, targets, targetKey: null, image: null, previewUrl: null, status: 'preparing', error: null, ctl: null, aiCalls: [] };
  const first = (iface && targets.find((t) => t.interfaceId === iface)) || targets[0];
  ps.targetKey = first ? targetKey(first) : null;
  state.sheet = ps;
  render();
  try {
    const image = await preparePhoto(file);
    if (state.sheet !== ps) return;
    ps.image = image;
    ps.previewUrl = URL.createObjectURL(image.blob);
    ps.status = 'ready';
    render();
  } catch (e) {
    if (state.sheet !== ps) return;
    fail((e && e.message) || 'Couldn\'t open that photo.');
  }
}

const photoTarget = (s) => s.targets.find((t) => targetKey(t) === s.targetKey) || null;
function photoEstimate(s) {
  const t = photoTarget(s);
  if (!t || !s.image) return null;
  const path = importAiPath();
  if (!path) return null;
  return estimatePhotoCost({ image: s.image, request: buildPhotoRequest({ image: s.image, target: t }) }, { path });
}

function importPhotoSheet(s) {
  const t = photoTarget(s);
  const est = s.status === 'ready' ? photoEstimate(s) : null;
  const pricey = est && needsCostConfirm({ estimateUsd: est.usd, remainingFreeUsd: null });
  const opts = s.targets.map((x) => `<option value="${esc(targetKey(x))}" ${t && targetKey(x) === targetKey(t) ? 'selected' : ''}>${esc(targetLabel(x))}</option>`).join('');
  let main;
  if (s.status === 'preparing') main = '<p class="hint imp-ai" role="status">Preparing the photo on your device…</p>';
  else if (s.status === 'thinking') main = '<p class="hint imp-ai" role="status">Reading the photo…</p>';
  else main = `<div class="card imp-ask" role="group" aria-label="Send this photo">
      <p><b>Send this photo to the AI to read it? It leaves your device.</b></p>
      <p class="hint">Only the photo, shrunk and with its location and camera details removed, and the column names of the table below are sent. Nothing else. ${pricey ? `<b>This may cost about ${esc(formatCost(est.usd))}.</b>` : ''}</p>
      <div class="sheet-actions"><button class="btn" data-act="close-sheet">Cancel</button><button class="btn primary" data-act="import-photo-send" ${t ? '' : 'disabled'}>Send</button></div></div>`;
  return `<div class="sheet-head"><div><h2>Read a photo</h2><p>The AI reads the rows it can see. You check them before anything is added.</p></div></div>
    ${s.previewUrl ? `<img class="imp-photo-preview" src="${esc(s.previewUrl)}" alt="The photo to read">` : ''}
    ${s.targets.length ? `<div class="card"><label class="row field"><span class="field-label">Into</span><select data-change="import-photo-target" aria-label="Which table" ${s.status === 'thinking' ? 'disabled' : ''}>${opts}</select></label></div>` : '<p class="hint">None of your apps can take new rows yet.</p>'}
    ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}
    ${main}
    ${s.status === 'thinking' ? '<div class="sheet-actions"><button class="btn" data-act="close-sheet">Cancel</button></div>' : ''}`;
}

async function importPhotoSend() {
  const s = state.sheet;
  if (!s || s.kind !== 'import-photo' || s.status !== 'ready') return;
  const t = photoTarget(s);
  if (!t) return;
  const path = importAiPath();
  if (!path) { s.error = 'Reading a photo needs AI. Add your own key in the key settings.'; render(); return; }
  // This tap is the per-photo OK. The one-time disclosure comes first; "Not now" sends nothing.
  if (!(await ensureAiConsent())) { if (state.sheet === s) { s.error = 'Nothing was sent.'; render(); } return; }
  if (state.sheet !== s) return;
  s.status = 'thinking'; s.error = null;
  s.ctl = new AbortController();
  render();
  const request = buildPhotoRequest({ image: s.image, target: t });
  const est = estimatePhotoCost({ image: s.image, request }, { path });
  try {
    let usage = null;
    const out = await askPhoto(request, { path, signal: s.ctl.signal, onUsage: (u) => { usage = u; } });
    if (usage) noteAiCall(s, { kind: 'photo', path, model: est.model, usage });
    if (state.sheet !== s) return;
    if (!out.table) { s.status = 'ready'; s.error = 'No rows could be read from that photo. Try a closer, brighter, flatter one.'; render(); return; }
    const calls = s.aiCalls;
    dropPhotoPreview(s);
    beginImport({ parsed: tableToParsed(out.table), source: { name: photoName(), kind: 'photo' }, preferIface: t.interfaceId, preferKey: targetKey(t), aiCalls: calls });
  } catch (e) {
    if (state.sheet !== s || (e && e.name === 'AbortError')) return;
    s.status = 'ready';
    s.error = (e && e.message) || 'The AI couldn\'t be reached.';
    render();
  }
}

function importHistorySheet(s) {
  const list = listImports();
  const costs = importCosts();
  const st = importStats();
  const rows = list.map((imp) => {
    const app = getIface(imp.target_iface);
    const where = `${app ? app.spec.name : imp.target_table} · ${imp.target_table}`;
    const cost = costs.get(imp.id);
    const stat = `Added ${imp.rows_added}, skipped ${dupText(imp.rows_skipped)}${imp.status === 'undone' && imp.kept ? ` · kept ${imp.kept} you changed` : ''}${cost ? ` · AI about ${formatCost(cost)}` : ''}`;
    const btn = imp.status === 'undone' ? '<span class="get done">Undone</span>' : imp.rows_added ? `<button class="get" data-act="import-undo" data-id="${esc(imp.id)}">Undo</button>` : '';
    return `<div class="row imp-hist" data-import="${esc(imp.id)}"><span class="item-main"><span class="item-title">${esc(imp.source)}</span><span class="item-sub">${esc(relTime(imp.created_at))} · ${esc(where)}</span><span class="item-sub">${esc(stat)}</span></span>${btn}</div>`;
  }).join('');
  const c = s.confirm;
  const panel = c ? `<div class="card imp-confirm" role="alertdialog" aria-label="Undo this import">
      ${c.edited ? `<p><b>${c.edited} ${c.edited === 1 ? 'row was' : 'rows were'} changed since import</b> — keep them or remove them too?</p>` : `<p><b>Undo this import?</b></p>`}
      ${c.gone ? `<p class="hint">${c.gone} ${c.gone === 1 ? 'row was' : 'rows were'} already deleted.</p>` : ''}
      ${c.children ? `<p class="hint">${c.children} linked ${c.children === 1 ? 'row' : 'rows'} in other tables go with them.</p>` : ''}
      <div class="sheet-actions"><button class="btn" data-act="import-undo-cancel">Cancel</button>${c.edited ? '<button class="btn danger" data-act="import-undo-all">Remove them too</button><button class="btn primary" data-act="import-undo-keep">Keep them</button>' : '<button class="btn primary" data-act="import-undo-keep">Undo import</button>'}</div></div>` : '';
  const metrics = st.total ? `<p class="hint imp-stats" role="status">${Math.round(st.successRate * 100)}% kept · ${st.total} import${st.total === 1 ? '' : 's'}, ${st.undone} undone · average AI cost ${esc(formatCost(st.avgCost))}. Counted on this device only.</p>` : '';
  return `<div class="sheet-head"><div><h2>Import history</h2><p>Undo removes exactly the rows an import added.</p></div></div>
    ${metrics}
    ${panel}
    ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}
    ${rows ? `<div class="card">${rows}</div>` : '<p class="hint center">No imports yet.</p>'}
    <div class="sheet-actions"><button class="btn" data-act="close-sheet">Done</button><button class="btn primary" data-act="import-open">Import data…</button></div>`;
}

function importUndoTap(id, removeEdited, confirmed = false) {
  const s = state.sheet;
  if (!isWritable()) { toast('OneBase is open in another tab'); return; }
  try {
    if (!confirmed) {
      const p = previewUndo(id);
      if (p.blockedBy) { s.error = `${p.blockedBy} Nothing was removed.`; render(); return; }
      if (p.edited.length || p.children) { s.confirm = { id, edited: p.edited.length, gone: p.gone, children: p.children }; s.error = null; render(); return; }
    }
    const r = undoImport(id, { removeEdited });
    if (s && s.kind === 'import-history') { s.confirm = null; s.error = null; }
    toast(`Removed ${rowsText(r.removed)}${r.kept ? `, kept ${r.kept} you changed` : ''}`);
    r.saved.then((ok) => { if (!ok) render(); });
  } catch (e) {
    if (s && s.kind === 'import-history') { s.confirm = null; s.error = e.message; } else toast(e.message);
  }
  render();
}

// ---------- agent flows ----------

const STOPPED = { aborted: true };
const abortableWait = (ms, signal) => new Promise((resolve) => {
  const t = setTimeout(resolve, ms);
  signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
});

async function ask(text, chat, currentSpec, scripted, signal, onProgress) {
  // The one-time AI disclosure comes first. "Not now" sends nothing and falls through to the scripted examples.
  if ((getKey() || serverAvailable()) && await ensureAiConsent()) {
    if (signal.aborted) return STOPPED;
    try {
      return await askModel({ chat, schema: schemaSummary(), currentSpec, signal, onProgress });
    } catch (e) {
      if (e && e.name === 'AbortError') return STOPPED;
      // Show what actually went wrong. Scripted replies are only for when no key is set.
      console.error('model call failed', e);
      return { reply: e instanceof TypeError ? `Something went wrong talking to Claude: ${e.message}` : e.message, spec: null, error: true };
    }
  }
  await abortableWait(650, signal);
  return signal.aborted ? STOPPED : scripted();
}

// A request being stopped by the user: the reply (if any) is dropped, nothing is applied.
function startRequest(v) {
  v.ctl = new AbortController();
  v.busy = true;
  v.stopped = false;
  v.stage = 'thinking';
  forceBottom = true;
  return v.ctl;
}

// What an agent message keeps from the model's answer: the plan and the follow-up ideas.
// Things the user asked for that the vocabulary can't do yet: keep them on the device (My Data).
const noteGaps = (out, name) => { if (out && out.gaps && out.gaps.length && isWritable()) Promise.resolve(recordGaps(out.gaps, name)).catch((e) => console.error(e)); };
const extras = (out) => ({ ...(out.brief ? { brief: out.brief } : {}), ...(out.suggestions && out.suggestions.length ? { suggestions: out.suggestions } : {}) });

async function sendNew(text) {
  const v = state.view;
  v.chat.push({ role: 'user', text });
  const ctl = startRequest(v);
  liveDrafts.set(v.id, v);
  persistDraft(v);
  render();
  const out = await ask(text, v.chat.map(({ role, text: t }) => ({ role, text: t })), v.draft, () => scriptedNew(text), ctl.signal, (st) => setStage(v, st));
  noteGaps(out, (out.spec && out.spec.name) || (v.draft && v.draft.name) || 'New interface');
  if (liveDrafts.get(v.id) === v) liveDrafts.delete(v.id);
  // Stopped: nothing is applied. Left the screen: the reply is still kept in the saved chat below.
  if (ctl.signal.aborted) return;
  v.busy = false;
  v.chat.forEach((m) => { m.draft = false; });
  const errs = out.spec ? validateSpec(out.spec) : [];
  if (out.spec && !errs.length) {
    v.draft = out.spec;
    v.installedId = null;
    v.chat.push({ role: 'agent', text: out.reply, draft: true, ...extras(out) });
  } else {
    v.chat.push({ role: 'agent', text: errs.length ? `I couldn't build that (${errs[0]})` : out.reply, draft: !!v.draft && !out.spec && false, ...(out.error || errs.length ? { error: true } : extras(out)) });
    if (v.draft) v.chat[v.chat.length - 1].draft = true;
  }
  persistDraft(v);
  // Re-render when this chat is open, or when Home is showing (its Recent chats line changes).
  if (state.view === v || (!state.view && !state.sheet && !state.block)) render();
}

async function sendIface(text) {
  const v = state.view;
  let iface = getIface(v.id);
  const chat = [...iface.chat, { role: 'user', text }];
  saveChat(iface.id, chat);
  const ctl = startRequest(v);
  render();
  const out = await ask(text, chat.map(({ role, text: t }) => ({ role, text: t })), iface.spec, () => scriptedEdit(text, iface.spec), ctl.signal, (st) => setStage(v, st));
  noteGaps(out, iface ? iface.spec.name : 'Interface');
  if (ctl.signal.aborted) return;
  iface = getIface(v.id);
  if (!iface) return;
  v.busy = false;
  const msg = { role: 'agent', text: out.reply };
  if (out.error) msg.error = true; else Object.assign(msg, extras(out));
  if (out.spec) {
    const errs = validateSpec(out.spec);
    if (errs.length) {
      msg.text = `I couldn't apply that (${errs[0]})`;
      msg.error = true;
    } else if (JSON.stringify(out.spec) !== JSON.stringify(iface.spec)) {
      const note = out.note || (text.length > 44 ? `${text.slice(0, 43)}…` : text);
      const r = reconcile(out.spec, iface.bindings);
      if (r.missing.length) {
        msg.text = `${out.reply} This needs access it doesn't have yet, so I've asked you to approve it.`;
        saveChat(iface.id, [...chat, msg]);
        if (state.view === v) openBind(out.spec, { mode: 'respec', ifaceId: iface.id, bindings: iface.bindings, note });
        return;
      }
      saveSpec(iface.id, out.spec, note);
      saveBindings(iface.id, r.bindings);
      msg.tag = `Applied as version ${versions(iface.id).length}`;
      const changes = diffSpecs(iface.spec, out.spec);
      if (changes.length) {
        msg.changes = changes; msg.version = versions(iface.id).length;
        // Which model made the change; shown muted under "What changed". Stored in the chat message only (no schema change).
        if (out.model) { msg.model = out.model; if (out.redone) msg.redone = true; }
      }
    }
  }
  saveChat(iface.id, [...chat, msg]);
  if (state.view === v) render();
}

function doUndo(id) {
  const res = undoLast(id);
  if (!res) return;
  const iface = getIface(id);
  const r = reconcile(iface.spec, iface.bindings);
  if (!r.missing.length) saveBindings(id, r.bindings);
  saveChat(id, [...iface.chat, { role: 'agent', text: `Undid "${res.note}". Back on version ${res.now}.`, tag: 'Undone' }]);
  toast(`Undone. Back on version ${res.now}`);
  if (r.missing.length) openBind(iface.spec, { mode: 'edit', ifaceId: id, bindings: iface.bindings });
}

function changeRule(ref, mutate) {
  const iface = getIface(state.view.id);
  const spec = clone(iface.spec);
  const b = blockAt(spec, ref);
  if (!b || b.type !== 'list') return;
  mutate(b);
  saveSpec(iface.id, spec, `Rule: ${describeRule(b, { ...iface, spec })}`);
  render();
}

// ---------- actions ----------

const actions = {
  tab(el) { state.tab = el.dataset.tab; state.view = null; render(); },
  // Log-sheet steppers: nudge the number by the field's step (only the input changes; no re-render).
  step(el) {
    const input = el.parentElement && el.parentElement.querySelector('input[type="number"]');
    if (!input) return;
    const step = Number(input.dataset.step) > 0 ? Number(input.dataset.step) : Number(input.step) > 0 ? Number(input.step) : 1;
    const base = input.value === '' ? (input.min !== '' ? Number(input.min) : 0) : Number(input.value);
    let v = (Number.isFinite(base) ? base : 0) + Number(el.dataset.dir) * step;
    if (input.min !== '' && v < Number(input.min)) v = Number(input.min);
    if (input.max !== '' && v > Number(input.max)) v = Number(input.max);
    input.value = String(Math.round(v * 1000) / 1000);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  },
  // Choice, rating: pick one button of a radio group (the hidden input holds the value). No re-render, so focus stays.
  'radio-pick'(el) {
    const group = el.closest('[data-radios]');
    const hid = group && group.querySelector('input[type="hidden"]');
    if (!hid) return;
    const rating = group.dataset.radios === 'rating';
    let value = el.dataset.value;
    // Tapping the chosen star again clears an optional rating.
    if (rating && el.dataset.clearable === '1' && hid.value === value) value = '';
    hid.value = value;
    const items = [...group.querySelectorAll('[role="radio"]')];
    const at = items.findIndex((b) => b.dataset.value === value);
    items.forEach((b, i) => {
      const on = rating ? Number(b.dataset.value) <= Number(value || 0) : i === at;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(rating ? b.dataset.value === value : i === at));
      b.tabIndex = (rating ? b.dataset.value === value || (value === '' && i === 0) : i === at) ? 0 : -1;
    });
    hid.dispatchEvent(new Event('input', { bubbles: true }));
  },
  theme(el) { const t = THEME(); if (t) t.set(el.dataset.pref); render(); },
  glass() { const t = THEME(); if (t && t.setGlass) t.setGlass(t.glass() === 'off' ? 'on' : 'off'); render(); },
  open(el) {
    const saved = ui.stacks[el.dataset.id];
    state.view = { type: 'iface', id: el.dataset.id, stack: Array.isArray(saved) ? [...saved] : undefined };
    render();
  },
  'home-resume'(el) {
    const saved = ui.stacks[el.dataset.id];
    state.view = { type: 'iface', id: el.dataset.id, stack: Array.isArray(saved) ? [...saved] : undefined };
    goFlowScreen(el.dataset.to);
    render();
  },
  back() { state.view = null; state.sheet = null; state.tab = 'home'; render(); },
  drawer() {
    if (!state.view || state.view.type !== 'iface' || state.sheet) return;
    state.sheet = { kind: 'drawer', id: state.view.id, fresh: true };
    render();
  },
  'look-open'() {
    const d = state.sheet;
    if (!d || d.kind !== 'drawer') return;
    const cur = normalizeLook(getIface(d.id).spec.look);
    state.sheet = { kind: 'look', id: d.id, fresh: true, look: cur || { ...LOOK_DEFAULT }, plain: !cur };
    render();
  },
  'look-hue'(el) { lookChange((l) => { l.hue = Number(el.dataset.hue); }, `.hue-sw[data-hue="${el.dataset.hue}"]`); },
  'look-set'(el) { lookChange((l) => { l[el.dataset.key] = el.dataset.val; }, `[data-act="look-set"][data-key="${el.dataset.key}"][data-val="${el.dataset.val}"]`); },
  'look-start'(el) {
    const l = STARTER_LOOKS[el.dataset.name];
    if (l) lookChange((cur) => { Object.assign(cur, l); }, `.look-chip[data-name="${el.dataset.name}"]`);
  },
  'look-plain'() {
    const s = state.sheet;
    if (!s || s.kind !== 'look') return;
    s.plain = true;
    s.focus = '.look-plain';
    render();
  },
  'look-save'() {
    const s = state.sheet;
    if (!s || s.kind !== 'look') return;
    const iface = getIface(s.id);
    if (!iface) return;
    const spec = clone(iface.spec);
    if (s.plain) delete spec.look; else spec.look = { ...s.look };
    const errs = validateSpec(spec);
    if (errs.length) { toast(errs[0]); return; }
    const changed = s.plain ? iface.spec.look !== undefined : !lookEquals(iface.spec.look, s.look);
    state.sheet = null;
    if (changed) {
      saveSpec(iface.id, spec, 'Changed the look');
      toast(s.plain ? 'Back to the plain look' : 'Look saved');
    }
    render();
  },
  'agent-chat'() {
    if (state.sheet || state.block) return;
    if (state.view && state.view.type === 'new') return; // the New-interface chat has no agent button
    state.sheet = { kind: 'agent-chat', fresh: true, focusIn: true };
    render();
  },
  'agent-new'() {
    const c = state.agent;
    if (c.ctl) c.ctl.abort();
    denyAllConsents();
    state.agent = newAgentChat();
    state.drafts.agent = '';
    render();
  },
  'agent-always'() { state.agent.always = !state.agent.always; render(); },
  'agent-tools'() { state.agent.showTools = !state.agent.showTools; render(); },
  'agent-tool-switch'(el) {
    if (!isWritable()) { toast('OneBase is open in another tab'); render(); return; }
    const i = getIface(el.dataset.id);
    if (!i) return;
    setToolsEnabled(i.id, !toolsEnabled(i, CATALOG_KEYS));
    agentFocus = `[data-act="agent-tool-switch"][data-id="${CSS.escape(i.id)}"]`;
    render();
  },
  'consent-allow'(el) { const r = consentWaiters.get(Number(el.dataset.id)); if (r) { consentWaiters.delete(Number(el.dataset.id)); r(true); render(); } },
  'consent-deny'(el) { const r = consentWaiters.get(Number(el.dataset.id)); if (r) { consentWaiters.delete(Number(el.dataset.id)); r(false); render(); } },
  'agent-undo'(el) {
    const m = state.agent.items[Number(el.dataset.i)];
    if (!m || !m.undo || m.undone) return;
    if (!isWritable()) { toast('OneBase is open in another tab'); render(); return; }
    try {
      undoAction(m.undo);
      m.undone = true;
      if (m.logId != null) setLogStatus(m.logId, 'undone');
      toast('Undone');
    } catch (e) { toast(e.message); }
    render();
  },
  'agent-retry'() {
    const c = state.agent;
    const last = c.items[c.items.length - 1];
    if (c.busy || !last || last.role !== 'error' || !last.retry) return;
    c.items.pop();
    const u = c.items[c.items.length - 1];
    if (u && u.role === 'user' && u.text === last.retry) c.items.pop();
    sendAgent(last.retry);
  },
  'agent-open'() { state.view.stopped = false; state.sheet = { kind: 'agent', id: state.view.id, fresh: true }; render(); },
  stop() {
    if (state.sheet && state.sheet.kind === 'agent-chat') {
      const c = state.agent;
      if (c.busy && c.ctl) { c.ctl.abort(); denyAllConsents(); }
      return;
    }
    const v = state.view;
    if (!v || !v.busy || !v.ctl) return;
    v.ctl.abort();
    v.busy = false;
    v.stopped = true;
    forceBottom = true;
    render();
  },
  copy(el) { const m = el.dataset.i === 'w' ? WELCOME : (currentChat()[Number(el.dataset.i)] || {}).text; if (m) copyText(m); },
  'edit-last'() {
    const id = chatId();
    const chat = currentChat();
    const i = chat.map((x) => x.role).lastIndexOf('user');
    if (i < 0 || state.view.busy) return;
    state.drafts[id] = chat[i].text;
    pendingFocus = { id };
    render();
  },
  retry() {
    const v = state.view;
    const chat = currentChat();
    const last = chat[chat.length - 1];
    if (v.busy || !last || !last.error) return;
    const rest = chat.slice(0, -1);
    const u = rest.length && rest[rest.length - 1].role === 'user' ? rest.pop() : null;
    if (!u) return;
    if (v.type === 'new') v.chat = rest; else saveChat(v.id, rest);
    v.type === 'new' ? sendNew(u.text) : sendIface(u.text);
  },
  'clear-draft'(el) {
    const form = el.closest('form');
    const ta = form.querySelector('textarea');
    ta.value = '';
    state.drafts[form.dataset.chat] = '';
    syncComposer(form);
    ta.focus({ preventScroll: true });
  },
  'to-latest'() { const sc = chatScroller(); if (sc) sc.scrollTo({ top: sc.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); },
  new() { state.drafts.new = ''; state.view = { type: 'new', id: newDraftId(), chat: [], draft: null, busy: false, installedId: null }; render(); },
  'draft-open'(el) {
    const d = getDraft(el.dataset.id);
    if (!d) { state.sheet = null; toast('That chat no longer exists'); render(); return; }
    state.drafts.new = '';
    state.sheet = null;
    state.view = viewFromDraft(d);
    forceBottom = true;
    render();
  },
  'drafts-all'() { state.sheet = { kind: 'drafts', fresh: true, confirm: null }; render(); },
  'draft-del'(el) { state.sheet.confirm = el.dataset.id; render(); },
  'draft-del-no'() { state.sheet.confirm = null; render(); },
  async 'draft-del-yes'(el) {
    if (!isWritable()) { toast('OneBase is open in another tab'); render(); return; }
    const id = el.dataset.id;
    const live = liveDrafts.get(id);
    if (live) { live.deleted = true; if (live.ctl) live.ctl.abort(); liveDrafts.delete(id); }
    const sheet = state.sheet;
    sheet.confirm = null;
    sheet.deleting = id;
    try { await deleteDraft(id); } catch (e) { console.error(e); }
    sheet.deleting = null;
    if (!listDrafts().length) state.sheet = null;
    toast('Chat deleted');
    render();
  },
  starter(el) {
    const v = state.view;
    const st = STARTERS[Number(el.dataset.i)];
    if (!st || v.busy || v.chat.length) return;
    if (!getKey()) { if (st.quick) sendNew(st.quick); return; }
    // With a key the idea goes into the box, so the user can adjust it before sending.
    state.drafts.new = st.prompt;
    pendingFocus = { id: 'new' };
    render();
  },
  chip(el) {
    if (state.sheet && state.sheet.kind === 'agent-chat') { if (!state.agent.busy) sendAgent(el.dataset.text); return; }
    if (state.view.busy) return; state.view.type === 'new' ? sendNew(el.dataset.text) : sendIface(el.dataset.text); },
  key() { state.sheet = { kind: 'key', fresh: true }; render(); },
  feedback() { openFeedback(); },
  'fb-kind'(el) { state.fbDraft.kind = el.dataset.kind; render(); },
  'fb-remove'(el) { state.fbDraft.images.splice(Number(el.dataset.i), 1); render(); },
  async 'fb-send'() {
    const s = state.sheet;
    const d = state.fbDraft;
    if (!s || s.kind !== 'feedback' || s.busy || !d.note.trim()) return;
    if (!isWritable()) { s.error = 'OneBase is open in another tab, so nothing can be saved here.'; render(); return; }
    s.busy = true;
    try {
      await saveFeedback({ kind: d.kind, note: d.note, images: d.images, context: s.ctx });
    } catch (e) {
      console.error(e);
      s.busy = false;
      s.error = 'Couldn\'t save your feedback on this device.';
      render();
      return;
    }
    state.fbDraft = { kind: 'bug', note: '', images: [] };
    state.sheet = s.returnTo || null;
    toast('Feedback saved');
    render();
    if (feedbackConfigured() && inboxConsent() == null) { openInboxConsent(); return; }
    const r = await syncInBackground();
    if (r && r.sent) { toast('Feedback sent'); if (!state.sheet) render(); }
  },
  'fb-sync'() {
    if (feedbackConfigured() && inboxConsent() == null) { openInboxConsent(); return; }
    syncInBackground().then((r) => { if (r) toast(r.sent ? `Sent ${r.sent}` : r.failed ? 'Couldn\'t send. Try again later' : 'Nothing to send'); render(); });
  },
  'fb-consent-allow'() {
    const s = state.sheet;
    setInboxConsent(true);
    state.sheet = s && s.returnTo ? s.returnTo : null;
    render();
    syncInBackground().then((r) => { if (r && r.sent) toast('Feedback sent'); if (!state.sheet) render(); });
  },
  'fb-consent-deny'() {
    const s = state.sheet;
    setInboxConsent(false);
    state.sheet = s && s.returnTo ? s.returnTo : null;
    toast('Feedback stays on this device');
    render();
  },
  'fb-inbox-toggle'() {
    if (hasInboxConsent()) { setInboxConsent(false); render(); return; }
    openInboxConsent({ force: true });
  },
  'fb-copy'(el) { copyText(feedbackAsText(listFeedback().filter((r) => r.id === el.dataset.id))); },
  'fb-copy-all'() { copyText(feedbackAsText(listFeedback())); },
  async 'fb-delete'(el) { await deleteFeedback(el.dataset.id); render(); },
  async 'shake-toggle'() {
    if (shake.on) { setShake(false); render(); return; }
    if (await enableShake()) toast('Shake is on'); else { setShake(false); toast('Motion access was not allowed'); }
    render();
  },
  'key-save'() {
    const input = $app.querySelector('input[name="key"]');
    setKey(input.value.trim());
    state.sheet = null;
    toast(getKey() ? 'Key saved on this device' : 'No key set. Using scripted examples');
    render();
  },
  'key-clear'() { setKey(''); state.sheet = null; toast('Key removed'); render(); },
  'import-open'(el) { openImportSource(el.dataset.iface || null); },
  'import-history'() { dropImportUndo(); state.sheet = { kind: 'import-history', fresh: !state.sheet || state.sheet.kind !== 'import-history', confirm: null, error: null }; render(); },
  'import-paste-go'() {
    const s = state.sheet;
    if (!s || s.kind !== 'import-src' || !(s.text || '').trim()) return;
    startImport(s.text, { name: 'Pasted text', kind: 'paste', preferIface: s.iface });
  },
  'import-photo-send'() { importPhotoSend(); },
  'import-samples-yes'() { importSamples(true); },
  'import-samples-no'() { importSamples(false); },
  'import-cost-yes'() { importCost(true); },
  'import-cost-no'() { importCost(false); },
  'import-new-app'() { importNewApp(); },
  'import-confirm'() { importConfirm(); },
  'import-undo'(el) { importUndoTap(el.dataset.id, false); },
  'import-undo-keep'() { const c = state.sheet && state.sheet.confirm; if (c) importUndoTap(c.id, false, true); },
  'import-undo-all'() { const c = state.sheet && state.sheet.confirm; if (c) importUndoTap(c.id, true, true); },
  'import-undo-cancel'() { state.sheet.confirm = null; state.sheet.error = null; render(); },
  'undo-import'() {
    const u = state.importUndo;
    if (!u || !u.id) return;
    dropImportUndo();
    try { const r = undoImport(u.id); toast(r.removed ? `Removed ${rowsText(r.removed)}` : 'Nothing to remove'); } catch (err) { toast(err.message); }
    render();
  },
  'ai-consent-yes'() { closeAiConsent(true); },
  'ai-consent-no'() { closeAiConsent(false); },
  'ai-consent-toggle'() {
    if (hasAiConsent()) { setAiConsent(false); toast('AI data sharing is off'); render(); return; }
    askAiConsent().then((ok) => { if (ok) toast('AI data sharing is on'); });
  },
  scrim() { actions['close-sheet'](); },
  'close-sheet'() {
    const s = state.sheet;
    if (s && s.kind === 'ai-consent') { closeAiConsent(false); return; }
    if (s && (s.kind === 'import' || s.kind === 'import-photo') && s.ctl) s.ctl.abort();
    if (s && s.kind === 'import-photo') dropPhotoPreview(s);
    if (s && s.kind === 'agent-chat') { focusFab = true; state.agent.always = false; denyAllConsents(); }
    state.sheet = s && s.kind === 'feedback' && s.returnTo ? s.returnTo : null;
    if (s && s.kind === 'bind' && s.mode === 'install') toast('Not installed. Nothing was shared.');
    render();
  },
  menu(el) { state.sheet = { kind: 'menu', id: el.dataset.id, fresh: true }; render(); },
  'menu-bind'() { const i = getIface(state.sheet.id); openBind(i.spec, { mode: 'edit', ifaceId: i.id, bindings: i.bindings }); },
  'menu-history'() { state.sheet = { kind: 'history', id: state.sheet.id }; render(); },
  'menu-uninstall'() { state.sheet = { kind: 'uninstall', id: state.sheet.id }; render(); },
  'confirm-uninstall'() {
    const i = getIface(state.sheet.id);
    const tables = [...new Set(Object.values(i.bindings).map((b) => b.table))];
    uninstall(i.id);
    state.sheet = null;
    state.view = null;
    state.tab = 'home';
    delete ui.stacks[i.id];
    toast(`${i.spec.name} removed. ${tables.map((t) => `${t}: ${rowsText(rowCount(t))} kept`).join(', ')}`);
    render();
  },
  history() { state.sheet = { kind: 'history', id: state.view.id, fresh: true }; render(); },
  undo() {
    const id = state.sheet && state.sheet.kind === 'history' ? state.sheet.id : state.view.id;
    doUndo(id);
    render();
  },
  restore(el) {
    const id = state.sheet.id;
    const v = versions(id).find((x) => String(x.id) === el.dataset.vid);
    if (!v) return;
    saveSpec(id, JSON.parse(v.spec), `Restored version ${el.dataset.n}`);
    const iface = getIface(id);
    const r = reconcile(iface.spec, iface.bindings);
    state.sheet = null;
    toast(`Restored version ${el.dataset.n}`);
    if (r.missing.length) openBind(iface.spec, { mode: 'edit', ifaceId: id, bindings: iface.bindings });
    else { saveBindings(id, r.bindings); render(); }
  },
  get(el) {
    const item = CATALOG.find((c) => c.key === el.dataset.key);
    openBind(clone(item.spec), { mode: 'install', chat: clone(item.chat), source: item.key });
  },
  'draft-bind'() {
    const v = state.view;
    openBind(clone(v.draft), { mode: 'install', draftId: v.id, chat: v.chat.map(({ role, text, brief, suggestions }) => ({ role, text, ...(brief ? { brief } : {}), ...(suggestions ? { suggestions } : {}) })) });
  },
  'bind-deny'() { actions['close-sheet'](); },
  'bind-allow'() {
    const s = state.sheet;
    const bindings = {};
    const toCreate = [];
    const toExtend = [];
    const existing = userTables();
    for (const need of s.spec.needs) {
      const c = s.choice[need.slot];
      if (c.table === '__new__') {
        const name = (c.newName || '').trim();
        if (!validIdent(name) || name.startsWith('_ob_') || name.toLowerCase().startsWith('sqlite_')) { s.error = 'Table names use letters, digits and underscores, and start with a letter.'; render(); return; }
        if (existing.includes(name) || toCreate.some((t) => t.name === name)) { s.error = `You already have a table called "${name}".`; render(); return; }
        toCreate.push({ name, need });
        const cols = {};
        for (const col of need.columns) cols[col.key] = col.key;
        bindings[need.slot] = { table: name, columns: cols, access: need.access };
      } else {
        const add = extendWith(need, c.table);
        if (add) { toExtend.push({ need, table: c.table, cols: add }); continue; }
        const m = matchTable(need, c.table);
        if (!m.ok) { s.error = `"${c.table}" doesn't have the columns this needs.`; render(); return; }
        const prev = s.bindings && s.bindings[need.slot];
        bindings[need.slot] = { table: c.table, columns: prev && prev.table === c.table ? { ...m.columns, ...prev.columns } : m.columns, access: need.access };
      }
    }
    for (const t of toCreate) createTable(t.name, t.need.columns);
    // Validation passed: add the missing columns (the statements run now), then bind as usual.
    for (const a of toExtend) {
      // Re-check right before altering: an earlier need may already have added the same column.
      const still = extendWith(a.need, a.table);
      if (still) addColumns(a.table, still);
      const m = matchTable(a.need, a.table);
      const prev = s.bindings && s.bindings[a.need.slot];
      bindings[a.need.slot] = { table: a.table, columns: prev && prev.table === a.table ? { ...m.columns, ...prev.columns } : m.columns, access: a.need.access };
    }
    state.sheet = null;
    if (s.mode === 'install') {
      const id = installInterface(s.spec, bindings, s.chat, s.source);
      if (s.draftId) { Promise.resolve(markInstalled(s.draftId, id)).catch((e) => console.error(e)); const lv = liveDrafts.get(s.draftId); if (lv) lv.installedId = id; }
      state.tab = 'home';
      state.view = { type: 'iface', id };
      toast(`${s.spec.name} installed`);
      // "New app from this file" hand-off: the app just built from a file's columns gets the file.
      if (pendingImport && s.draftId && pendingImport.viewId === s.draftId) { const p = pendingImport; pendingImport = null; beginImport({ ...p, preferIface: id }); return; }
    } else {
      if (s.mode === 'respec') {
        const before = getIface(s.ifaceId);
        saveSpec(s.ifaceId, s.spec, s.note || 'Changed');
        const note = { role: 'agent', text: 'Access approved and the change is applied.', tag: `Applied as version ${versions(s.ifaceId).length}` };
        const changes = before ? diffSpecs(before.spec, s.spec) : [];
        if (changes.length) { note.changes = changes; note.version = versions(s.ifaceId).length; }
        saveChat(s.ifaceId, [...(before || getIface(s.ifaceId)).chat, note]);
      }
      saveBindings(s.ifaceId, bindings);
      toast(s.mode === 'respec' ? 'Change applied' : 'Bindings updated');
    }
    render();
  },
  'edit-rule'(el) {
    const ref = el.dataset.block;
    state.view.ruleOpen = state.view.ruleOpen === ref ? null : ref;
    render();
  },
  go(el) {
    const v = state.view;
    if (!v || v.type !== 'iface') return;
    const stack = screenStack(getIface(v.id));
    if (el.dataset.to === 'back') { if (stack.length > 1) stack.pop(); } else stack.push(el.dataset.to);
    v.ruleOpen = null;
    render();
  },
  // Bottom tab bar: switching tabs replaces the stack.
  'iface-tab'(el) {
    const v = state.view;
    if (!v || v.type !== 'iface') return;
    const iface = getIface(v.id);
    if (!tabsOf(iface.spec).some((t) => t.screen === el.dataset.screen)) return;
    v.stack = [el.dataset.screen];
    v.ruleOpen = null;
    render();
  },
  // A filter block's chip or period. The choice lives in the view only.
  'filter-set'(el) {
    const v = state.view;
    if (!v || v.type !== 'iface') return;
    const iface = getIface(v.id);
    const b = blockAt(iface.spec, el.dataset.block);
    if (!b || b.type !== 'filter') return;
    const need = iface.spec.needs.find((n) => n.slot === b.slot);
    const meta = need && need.columns.find((c) => c.key === b.col);
    if (!meta) return;
    let val = el.dataset.value || '';
    if (DATE_KINDS.includes(meta.kind)) { if (!filterPeriods(b).includes(val)) return; } else if (val === '') val = null;
    (v.filters ||= {})[el.dataset.block] = val;
    render();
  },
  'edit-row'(el) {
    const v = state.view;
    if (!v || v.type !== 'iface' || state.sheet) return;
    const iface = getIface(v.id);
    const b = blockAt(iface.spec, el.dataset.block);
    if (!b || b.type !== 'list' || !b.edit || !iface.bindings[b.slot] || !canWrite(iface.bindings[b.slot].access)) return;
    const m = editFields(iface, b.slot, el.dataset.row);
    if (!m) { toast('That row no longer exists'); render(); return; }
    state.sheet = { kind: 'edit-row', slot: b.slot, row: m.id, values: Object.fromEntries(m.fields.map((f) => [f.key, f.value])), confirm: false, plan: null, error: null, fresh: true };
    render();
  },
  'delete-row'() {
    const s = state.sheet;
    if (!s || s.kind !== 'edit-row') return;
    try {
      const iface = getIface(state.view.id);
      s.plan = deleteImpact(s.slot, s.row, { iface, interfaces: loadInterfaces() });
      s.confirm = true;
      s.error = null;
    } catch (err) { s.error = err.message; }
    render();
  },
  'cancel-delete'() {
    const s = state.sheet;
    if (!s || s.kind !== 'edit-row') return;
    if (s.from === 'action') state.sheet = null; // opened by a Remove action: there is no edit form to go back to
    else { s.confirm = false; s.error = null; }
    render();
  },
  'confirm-delete-row'() {
    const s = state.sheet;
    const v = state.view;
    if (!s || s.kind !== 'edit-row' || !s.confirm) return;
    try {
      const iface = getIface(v.id);
      const plan = deleteImpact(s.slot, s.row, { iface, interfaces: loadInterfaces() });
      const r = deleteRows(plan, { confirm: true });
      state.sheet = null;
      dropGoneRows(iface);
      showUndo(r.rows, 'Deleted');
    } catch (err) {
      s.error = err.message;
    }
    render();
  },
  'undo-delete'() {
    const u = state.undo;
    if (!u) return;
    dropUndo();
    try {
      restoreRows(u.captured);
      toast('Restored');
    } catch (err) { toast(`Couldn't undo: ${err.message}`); }
    render();
  },
  // A yes/no switch in a form or the edit sheet: flips its hidden input.
  'bool-toggle'(el) {
    const hid = el.parentElement && el.parentElement.querySelector('input[type="hidden"]');
    if (!hid) return;
    const on = hid.value !== '1';
    hid.value = on ? '1' : '0';
    hid.dataset.touched = '1';
    el.classList.toggle('on', on);
    el.setAttribute('aria-checked', String(on));
    if (state.sheet && state.sheet.kind === 'edit-row' && state.sheet.values) state.sheet.values[hid.name] = hid.value;
    syncFormWhen(el.closest('form'));
  },
  // A tapped list row opens its detail screen, which receives the row id.
  'open-row'(el) {
    const v = state.view;
    if (!v || v.type !== 'iface' || !/^\d+$/.test(el.dataset.row || '')) return;
    screenStack(getIface(v.id)).push(`${el.dataset.to}:${el.dataset.row}`);
    v.ruleOpen = null;
    render();
  },
  // Show a flow's screen: pop back to it when it is already on the stack, else push it.
  'resume-flow'(el) { goFlowScreen(el.dataset.to); render(); },
  'flow-start'(el) {
    const v = state.view;
    if (!v || v.type !== 'iface') return;
    try {
      const iface = getIface(v.id);
      const r = startFlow(iface, el.dataset.slot);
      goFlowScreen(r.screen);
      if (!r.existed) { toast(`Saving to ${r.table}…`); whenSaved().then((ok) => { if (ok) requestPersistence(); savedToast(ok, 'Started'); }); }
    } catch (err) { toast(err.message); }
    render();
  },
  'flow-finish'(el) { finishFlowButton(el.dataset.slot, false); },
  // "N exercises are still open. Finish them too?" answered Yes.
  'children-go'() {
    const s = state.sheet;
    if (!s || s.kind !== 'children-confirm') return;
    state.sheet = null;
    if (s.node) performNodeAction(s.node, s.rows, { ...s.extra, finishChildren: true });
    else finishFlowButton(s.slot, true);
  },
  // ---- row controls and actions of cards and lines (section 6). Each write re-renders: saving no longer does. ----
  // ---- lists (phase 2a section C) ----
  // Move up / Move down (keyboard and screen readers; the grab handle drags with a pointer instead).
  'row-move'(el) {
    const row = el.closest('.rrow');
    if (!row) return;
    const dir = Number(el.dataset.dir) < 0 ? -1 : 1;
    const sibs = [...row.parentElement.children].filter((c) => c.classList.contains('rrow'));
    const i = sibs.indexOf(row);
    const other = sibs[i + dir];
    if (!other) return;
    commitMove(el.dataset.coll, el.dataset.rid, dir < 0 ? { before: other.dataset.rid } : { after: other.dataset.rid }, dir);
  },
  // Share a list as plain text: the share sheet when there is one, else the clipboard.
  'list-share'(el) {
    const v = state.view;
    if (!v || v.type !== 'iface') return;
    let r;
    try {
      const iface = getIface(v.id);
      r = shareListText(iface, el.dataset.block, { row: topOf(screenStack(iface)).row, filters: v.filters });
    } catch (err) { toast(err.message); render(); return; }
    if (!r.count) { toast('Nothing to share'); render(); return; }
    shareText(r);
  },
  'calc-reset'(el) {
    const v = state.view;
    if (!v || v.type !== 'iface') return;
    delete calcFor(v.id)[el.dataset.calc];
    saveCalc(v.id);
    render();
  },
  'calc-save'(el) {
    const v = state.view;
    if (!v || v.type !== 'iface') return;
    try {
      const { table } = saveCalculator(getIface(v.id), el.dataset.calc, calcFor(v.id)[el.dataset.calc]);
      toast(`Saving to ${table}…`);
      whenSaved().then((ok) => { if (ok) requestPersistence(); savedToast(ok, `Saved to ${table}`); });
    } catch (err) {
      toast(err.message);
    }
    render();
  },
  'search-clear'(el) {
    const v = state.view;
    if (!v || v.type !== 'iface') return;
    const input = $app.querySelector(`[data-search="${CSS.escape(el.dataset.block)}"]`);
    clearTimeout(searchTimer);
    (v.filters ||= {})[el.dataset.block] = '';
    if (input) { input.value = ''; input.focus({ preventScroll: true }); }
    el.hidden = true;
    refreshSearched(el.dataset.block);
  },
  'row-toggle'(el) { rowControl(el, (iface) => toggleRowCol(iface, el.dataset.node, el.dataset.rows)); },
  'row-step'(el) { rowControl(el, (iface) => stepRowCol(iface, el.dataset.node, el.dataset.rows, Number(el.dataset.dir))); },
  'row-action'(el) {
    const v = state.view;
    if (!v || v.type !== 'iface' || state.sheet) return;
    const hit = nodeAt(getIface(v.id).spec, el.dataset.node);
    // An action inside a groupTemplate knows its group ($group).
    const extra = el.dataset.group !== undefined ? { group: { value: el.dataset.group, isNull: el.dataset.groupNull === '1' } } : {};
    if (hit && hit.node.confirm && hit.node.op !== 'delete') {
      state.sheet = { kind: 'act-confirm', node: el.dataset.node, rows: el.dataset.rows, extra, label: hit.node.label, error: null, fresh: true };
      render();
      return;
    }
    performNodeAction(el.dataset.node, el.dataset.rows, extra);
  },
  'act-confirm-go'() {
    const s = state.sheet;
    if (!s || s.kind !== 'act-confirm') return;
    state.sheet = null;
    performNodeAction(s.node, s.rows, s.extra);
  },
  'retry-save'() { retrySave().then((ok) => { toast(ok ? 'Saved' : 'Still not saved'); render(); }); },
  'retry-open'() { state.block = { ...state.block, busy: true }; render(); becomeWriter(); },
  reload() { location.reload(); },
  'take-over'() { state.block = { kind: 'loading' }; render(); writerLock.takeOver(); },
  'persist-ask'() { requestPersistence(true); },
  'a2hs-dismiss'() { try { localStorage.setItem(A2HS_KEY, '1'); } catch { /* private mode */ } render(); },
  'gaps-copy'() { copyText(gapsAsText()); },
  async 'gaps-clear'() { await clearGaps(); toast('List cleared'); render(); },
  export() {
    download(exportBytes(), 'onebase.sqlite');
    toast('Exported onebase.sqlite');
  },
  async 'confirm-restore'() {
    const s = state.sheet;
    if (!s || s.kind !== 'restore' || s.busy) return;
    if (!isWritable()) { s.error = 'OneBase is open in another tab, so nothing can be restored here.'; render(); return; }
    s.busy = true;
    s.error = null;
    render();
    download(exportBytes(), s.backupName);
    let ok = false;
    try {
      ok = await replaceWith(s.bytes, (exec) => { META_SQL.forEach((sql) => exec(sql)); try { exec(ORIGIN_COLUMN_SQL); } catch { /* already there */ } });
    } catch (e) {
      console.error(e);
    }
    if (!ok) {
      s.busy = false;
      s.error = 'Couldn\'t save the restored database. Your current data is unchanged.';
      render();
      return;
    }
    state.sheet = null;
    state.view = null;
    state.tab = 'data';
    toast(`Restored ${s.name}`);
    requestPersistence();
    render();
  },
};

// ---------- lists: reorder, search, share (phase 2a section C) ----------

// Write a move, redraw once, and give the same Move button focus back (a keyboard user keeps their place).
function commitMove(addr, rid, where, dir = 0) {
  const v = state.view;
  if (!v || v.type !== 'iface' || state.sheet) return;
  try { moveRow(getIface(v.id), addr, rid, where); } catch (err) { toast(err.message); }
  render();
  if (!dir) return;
  const row = [...$app.querySelectorAll('.rrow')].find((r) => r.dataset.rid === String(rid) && r.dataset.rcoll === addr);
  const btns = row ? [...row.querySelectorAll('.rmove')] : [];
  const pick = btns.find((b) => Number(b.dataset.dir) === dir && !b.disabled) || btns.find((b) => !b.disabled);
  if (pick) pick.focus();
}

// Pointer drag of a grab handle. Only the handle has touch-action: none, so the rest of the list still scrolls. The
// row lifts and follows the pointer with a transform; the rows around it slide to open a gap; nothing is re-rendered
// until the drop, which writes once.
let drag = null;
function dragLayout() {
  const d = drag;
  const dy = (d.y - d.y0) + (d.sc.scrollTop - d.sc0);
  d.row.style.transform = `translateY(${dy}px) scale(1.02)`;
  const centre = d.tops[d.from] + d.hs[d.from] / 2 + dy;
  let to = 0;
  d.rows.forEach((r, i) => { if (i !== d.from && d.tops[i] + d.hs[i] / 2 < centre) to++; });
  d.to = to;
  d.rows.forEach((r, i) => {
    if (i === d.from) return;
    const off = i < d.from && i >= to ? d.shift : i > d.from && i <= to ? -d.shift : 0;
    r.style.transform = off ? `translateY(${off}px)` : '';
  });
}
function dragScrollLoop() {
  const d = drag;
  if (!d) return;
  const r = d.sc.getBoundingClientRect();
  const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, window.innerHeight);
  const edge = 70;
  let v = 0;
  if (d.y < top + edge) v = -Math.ceil(((top + edge - d.y) / edge) * 16);
  else if (d.y > bottom - edge) v = Math.ceil(((d.y - (bottom - edge)) / edge) * 16);
  if (v) { const before = d.sc.scrollTop; d.sc.scrollTop = before + v; if (d.sc.scrollTop !== before) dragLayout(); }
  d.raf = requestAnimationFrame(dragScrollLoop);
}
function dragClean(d) {
  cancelAnimationFrame(d.raf);
  document.documentElement.classList.remove('is-reordering');
  d.rows.forEach((r) => { r.classList.remove('dragging', 'rshift', 'settling'); r.style.transform = ''; });
  try { d.handle.releasePointerCapture(d.pid); } catch { /* already released */ }
}
function dragEnd(e, cancel) {
  const d = drag;
  if (!d || (e && e.pointerId !== d.pid)) return;
  drag = null;
  d.handle.removeEventListener('pointermove', dragMove);
  d.handle.removeEventListener('pointerup', dragUp);
  d.handle.removeEventListener('pointercancel', dragCancel);
  d.handle.removeEventListener('lostpointercapture', dragCancel);
  cancelAnimationFrame(d.raf);
  const moved = !cancel && d.to !== d.from;
  if (!moved) {
    // Settle back into place.
    d.rows.forEach((r) => { r.classList.add('settling'); r.style.transform = ''; });
    setTimeout(() => dragClean(d), 160);
    return;
  }
  // Settle into the gap, then write once and redraw.
  const land = d.to > d.from ? d.tops[d.to] + d.hs[d.to] - d.hs[d.from] : d.tops[d.to];
  d.row.classList.add('settling');
  d.row.style.transform = `translateY(${land - d.tops[d.from]}px)`;
  const order = d.rows.slice();
  order.splice(d.to, 0, order.splice(d.from, 1)[0]);
  const where = d.to < order.length - 1 ? { before: order[d.to + 1].dataset.rid } : { after: order[d.to - 1].dataset.rid };
  const addr = d.row.dataset.rcoll, rid = d.row.dataset.rid;
  setTimeout(() => { dragClean(d); commitMove(addr, rid, where, 0); }, 140);
}
function dragMove(e) {
  if (!drag || e.pointerId !== drag.pid) return;
  drag.y = e.clientY;
  dragLayout();
}
const dragUp = (e) => dragEnd(e, false);
const dragCancel = (e) => dragEnd(e, true);
$app.addEventListener('pointerdown', (e) => {
  const handle = e.target.closest && e.target.closest('[data-handle]');
  if (!handle || drag || (e.pointerType === 'mouse' && e.button !== 0) || state.sheet) return;
  const row = handle.closest('.rrow');
  if (!row) return;
  const rows = [...row.parentElement.children].filter((c) => c.classList.contains('rrow'));
  const sc = row.closest('.scroll') || document.scrollingElement;
  const scBox = sc.getBoundingClientRect ? sc.getBoundingClientRect() : { top: 0 };
  const rects = rows.map((r) => r.getBoundingClientRect());
  const from = rows.indexOf(row);
  const gap = from < rows.length - 1 ? rects[from + 1].top - rects[from].bottom : from > 0 ? rects[from].top - rects[from - 1].bottom : 0;
  e.preventDefault();
  drag = {
    pid: e.pointerId, handle, row, rows, from, to: from, sc, sc0: sc.scrollTop, y0: e.clientY, y: e.clientY,
    tops: rects.map((r) => r.top - scBox.top + sc.scrollTop), hs: rects.map((r) => r.height), shift: rects[from].height + Math.max(gap, 0), raf: 0,
  };
  try { handle.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
  handle.addEventListener('pointermove', dragMove);
  handle.addEventListener('pointerup', dragUp);
  handle.addEventListener('pointercancel', dragCancel);
  handle.addEventListener('lostpointercapture', dragCancel);
  document.documentElement.classList.add('is-reordering');
  rows.forEach((r) => r.classList.add(r === row ? 'dragging' : 'rshift'));
  dragLayout();
  drag.raf = requestAnimationFrame(dragScrollLoop);
});
$app.addEventListener('contextmenu', (e) => { if (e.target.closest && e.target.closest('[data-handle]')) e.preventDefault(); });

// Search: typing redraws only the blocks the search filters (lists, collections, stats, charts of its slot), in place,
// so the box keeps focus and caret. The text lives in the view like a filter choice.
let searchTimer = null;
function refreshSearched(ref) {
  const v = state.view;
  if (!v || v.type !== 'iface' || state.block) return;
  const iface = getIface(v.id);
  const sb = blockAt(iface.spec, ref);
  if (!sb || sb.type !== 'search') return;
  const top = topOf(screenStack(iface));
  const screen = screenById(iface.spec, top.id);
  if (!screen) return;
  const only = new Set();
  (screen.blocks || []).forEach((b, i) => { if (b && b.slot === sb.slot && ['list', 'collection', 'stats', 'chart'].includes(b.type)) only.add(`${screen.id}.${i}`); });
  if (!only.size) return;
  const parts = renderScreenParts(iface, top.id, { ruleOpen: v.ruleOpen, row: top.row, filters: v.filters, calc: calcFor(v.id), only, tag: true });
  for (const [bref, html] of Object.entries(parts.blocks)) {
    const el = $app.querySelector(`[data-bref="${CSS.escape(bref)}"]`);
    if (el) el.outerHTML = html;
  }
  syncTimers();
}
function onSearchInput(el) {
  const v = state.view;
  if (!v || v.type !== 'iface') return;
  (v.filters ||= {})[el.dataset.search] = el.value;
  const clear = el.parentElement && el.parentElement.querySelector('.search-clear');
  if (clear) clear.hidden = el.value === '';
  clearTimeout(searchTimer);
  const ref = el.dataset.search;
  searchTimer = setTimeout(() => refreshSearched(ref), 150);
}

// Calculator blocks (0.5.1): what is typed is kept per interface and block ("<screen>.<index>" -> { key: text }), in memory
// (so it survives re-renders and leaving the screen) and in localStorage (so it survives a reload). Typing recomputes the
// results card in place; no render, so the field keeps focus and caret.
const CALC_KEY = 'onebase.calc.';
const calcStore = {};
function calcFor(id) {
  if (calcStore[id]) return calcStore[id];
  const out = {};
  try {
    const j = JSON.parse(localStorage.getItem(CALC_KEY + id));
    if (j && typeof j === 'object' && !Array.isArray(j)) {
      for (const [ref, vals] of Object.entries(j)) {
        if (!vals || typeof vals !== 'object' || Array.isArray(vals)) continue;
        const o = Object.create(null);
        for (const [k, t] of Object.entries(vals)) if (typeof t === 'string' && t.length <= 40) o[k] = t;
        out[ref] = o;
      }
    }
  } catch { /* storage unavailable or not JSON: start from the defaults */ }
  return (calcStore[id] = out);
}
function saveCalc(id) {
  try { localStorage.setItem(CALC_KEY + id, JSON.stringify(calcStore[id] || {})); } catch { /* storage unavailable */ }
}
function onCalcInput(el) {
  const v = state.view;
  if (!v || v.type !== 'iface') return;
  const ref = el.dataset.calc;
  const store = calcFor(v.id);
  (store[ref] ||= Object.create(null))[el.dataset.key] = el.value;
  saveCalc(v.id);
  if (el.type === 'range') { const out = el.parentElement && el.parentElement.querySelector('output'); if (out) out.textContent = `${out.dataset.prefix || ''}${el.value}${out.dataset.suffix || ''}`; }
  const iface = getIface(v.id);
  const b = iface && blockAt(iface.spec, ref);
  const box = b && b.type === 'calculator' ? $app.querySelector(`[data-calc-out="${CSS.escape(ref)}"]`) : null;
  if (box) box.innerHTML = calcResultsHtml(b, store[ref]);
}

// Share a list's text: navigator.share where there is one (a secure page), else copy it.
async function shareText({ text, title }) {
  if (typeof navigator.share === 'function' && window.isSecureContext) {
    try { await navigator.share({ title, text }); return; } catch (err) {
      if (err && err.name === 'AbortError') return; // the person closed the share sheet
    }
  }
  copyText(text);
}

// A toggle or stepper: write, then redraw and give the same control focus back (a keyboard user keeps their place).
function rowControl(el, write) {
  const v = state.view;
  if (!v || v.type !== 'iface' || state.sheet) return;
  const ctl = el.dataset.ctl;
  const had = document.activeElement === el;
  try { write(getIface(v.id)); } catch (err) { toast(err.message); }
  render();
  if (had && ctl) {
    const again = $app.querySelector(`[data-ctl="${CSS.escape(ctl)}"]`);
    if (again && !again.disabled) again.focus({ preventScroll: true });
  }
}

// Run an action node of the open interface. insert, stamp and finish write at once; delete goes through the
// same confirm sheet and Undo toast as the edit sheet's Delete (js/rows.js).
function performNodeAction(addr, rows, extra = {}) {
  const v = state.view;
  if (!v || v.type !== 'iface') return;
  try {
    const iface = getIface(v.id);
    const r = runNodeAction(iface, addr, rows, extra);
    if (r.op === 'finish-confirm') {
      state.sheet = { kind: 'children-confirm', node: addr, rows, extra, slot: r.slot, children: r.children, fresh: true };
    } else if (r.op === 'delete') {
      const plan = deleteImpact(r.slot, r.id, { iface, interfaces: loadInterfaces() });
      if (plan.blockedBy || plan.total > 0 || r.confirm) {
        state.sheet = { kind: 'edit-row', slot: r.slot, row: r.id, values: {}, confirm: true, plan, error: null, from: 'action', fresh: true };
      } else {
        const d = deleteRows(plan, { confirm: true });
        dropGoneRows(iface);
        showUndo(d.rows, 'Deleted');
      }
    } else if (r.op === 'finish' && !activeFlow(iface)) {
      v.stack = [homeScreenId(iface.spec)];
      v.ruleOpen = null;
    }
  } catch (err) { toast(err.message); }
  render();
}

// "2 exercises are still open." (the question is added by the sheet)
function openChildrenText(c) {
  const parts = (c.parts || []).map((p) => {
    const name = String(p.label || p.slot).toLowerCase();
    return `${p.count} ${p.count === 1 && /s$/.test(name) ? name.slice(0, -1) : name}`;
  });
  const what = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] || 'Some items';
  return `${what} ${c.total === 1 ? 'is' : 'are'} still open.`;
}

// The Finish button of a top-level flow. With open child rows it asks first (section 9).
function finishFlowButton(slot, children) {
  const v = state.view;
  if (!v || v.type !== 'iface') return;
  try {
    const iface = getIface(v.id);
    const r = finishFlow(iface, slot, children ? { children: true } : {});
    if (r && r.needsConfirm) {
      state.sheet = { kind: 'children-confirm', slot, children: r.children, fresh: true };
    } else {
      v.stack = [homeScreenId(iface.spec)];
      v.ruleOpen = null;
      if (r) { toast(`Saving to ${r.table}…`); whenSaved().then((ok) => savedToast(ok, 'Finished')); }
    }
  } catch (err) { toast(err.message); }
  render();
}

// Section 13: form fields with `when` show and hide as the person changes another field, with no re-render (focus stays).
function syncFormWhen(form) {
  if (!form || !form.querySelectorAll) return;
  form.querySelectorAll('[data-when]').forEach((box) => {
    let w;
    try { w = JSON.parse(box.dataset.when); } catch { return; }
    const src = form.elements[w.col];
    const srcBox = src && src.closest ? src.closest('[data-when]') : null;
    const val = src && !(srcBox && srcBox.hidden) ? src.value : '';
    const ok = whenHolds(w, val, box.dataset.whenKind);
    box.hidden = !ok;
    box.querySelectorAll('input, select, textarea, button').forEach((i) => { i.disabled = !ok; });
  });
}

// After a delete: screens opened for a row that no longer exists are popped (with anything above them).
function dropGoneRows(iface) {
  const stack = screenStack(iface);
  for (let i = 0; i < stack.length; i++) {
    const p = parseEntry(stack[i]);
    if (!p || p.row === null) continue;
    const slots = rowSlotsOf(iface.spec, p.id).filter((sl) => iface.bindings[sl]);
    const gone = slots.length > 0 && slots.every((sl) => {
      try { return !query(`SELECT 1 AS x FROM ${qi(iface.bindings[sl].table)} WHERE rowid = ?`, [p.row]).length; } catch { return false; }
    });
    if (gone) { stack.length = i; break; }
  }
  if (!stack.length) stack.push(homeScreenId(iface.spec));
  state.view.ruleOpen = null;
}

function goFlowScreen(screenId) {
  const v = state.view;
  const stack = screenStack(getIface(v.id));
  const at = stack.findIndex((e) => (parseEntry(e) || {}).id === screenId);
  if (at >= 0) stack.length = at + 1; else stack.push(screenId);
  v.ruleOpen = null;
}

function download(bytes, name) {
  const blob = new Blob([bytes], { type: 'application/vnd.sqlite3' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

async function pickRestoreFile(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  if (!isWritable()) { toast('OneBase is open in another tab'); return; }
  let bytes;
  try { bytes = new Uint8Array(await file.arrayBuffer()); } catch (e) { toast('Couldn\'t read that file'); return; }
  const res = await inspectSqlite(bytes);
  if (!res.ok) { toast(res.error); render(); return; }
  state.sheet = { kind: 'restore', fresh: true, name: file.name, bytes, summary: res.summary, backupName: `onebase-backup-${stamp()}.sqlite` };
  render();
}

// ---------- events ----------

// After a long-press opens a menu, ignore the click from lifting the finger
// unless it lands on a button inside the sheet.
let suppressUntil = 0;
$app.addEventListener('click', (e) => {
  if (Date.now() < suppressUntil && !e.target.closest('.sheet')) { e.preventDefault(); return; }
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.act];
  if (fn) fn(el, e);
});

$app.addEventListener('toggle', (e) => {
  const d = e.target;
  if (d.matches && d.matches('details[data-fbinfo]') && state.sheet && state.sheet.kind === 'feedback') { state.sheet.info = d.open; return; }
  if (!d.matches || !d.matches('details[data-plan]')) return;
  if (d.open) state.plans.add(d.dataset.plan); else state.plans.delete(d.dataset.plan);
}, true);

$app.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  const kind = form.dataset.form;
  if (kind === 'key') { actions['key-save'](); return; }
  if (kind === 'import-follow') { const s = state.sheet; const note = (new FormData(form).get('note') || '').trim(); if (s && s.kind === 'import' && note && s.ai.status !== 'thinking') { s.follow = ''; importAskAi(note); } return; }
  if (kind === 'chat' && form.dataset.chat === 'agent') {
    const text = new FormData(form).get('msg').trim();
    if (!text || state.agent.busy) return;
    state.drafts.agent = '';
    sendAgent(text);
    return;
  }
  if (kind === 'chat') {
    const text = new FormData(form).get('msg').trim();
    if (!text || state.view.busy) return;
    state.drafts[form.dataset.chat] = '';
    state.view.type === 'new' ? sendNew(text) : sendIface(text);
    return;
  }
  if (kind === 'edit-row') {
    const s = state.sheet;
    if (!s || s.kind !== 'edit-row') return;
    try {
      const { table } = updateRow(getIface(state.view.id), s.slot, s.row, new FormData(form));
      state.sheet = null;
      toast(`Saving to ${table}…`);
      whenSaved().then((ok) => savedToast(ok, `Saved to ${table}`));
    } catch (err) {
      s.error = err.message;
    }
    render();
    return;
  }
  try {
    const iface = getIface(state.view.id);
    const top = topOf(screenStack(iface));
    const { table, then } = submitForm(iface, kind, new FormData(form), { row: top.row });
    skipLogKeep = true;
    if (then) actions.go({ dataset: { to: then } });
    toast(`Saving to ${table}…`);
    whenSaved().then((ok) => { if (ok) requestPersistence(); savedToast(ok, `Saved to ${table}`); });
  } catch (err) {
    toast(err.message);
  }
  render();
});

$app.addEventListener('change', (e) => {
  const el = e.target;
  if (el.form && el.form.dataset && el.form.dataset.form) syncFormWhen(el.form);
  const c = el.dataset.change;
  if (c === 'model') { setModel(el.value); return; }
  if (c === 'restore-file') { pickRestoreFile(el); return; }
  if (c === 'fb-files') { pickFeedbackFiles(el); return; }
  if (c === 'import-file') { pickImportFile(el); return; }
  if (c === 'import-photo') { pickImportPhoto(el); return; }
  if (c === 'import-photo-target') { const s = state.sheet; if (s && s.kind === 'import-photo') { s.targetKey = el.value; s.error = null; render(); } return; }
  if (c === 'import-target' || c === 'import-col' || c === 'import-fmt') { importChange(c, el); return; }
  if (c === 'bind-table') { state.sheet.choice[el.dataset.slot].table = el.value; state.sheet.error = null; render(); }
  if (c === 'rule-sort') { const [col, dir] = el.value.split(':'); changeRule(el.dataset.block, (b) => { b.sort = { col, dir }; }); }
  if (c === 'rule-filter') changeRule(el.dataset.block, (b) => { b.filter = el.value === '' ? null : { col: el.dataset.col, value: el.value }; });
  if (c === 'rule-limit') changeRule(el.dataset.block, (b) => { b.limit = Number(el.value); });
});

$app.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset && el.dataset.search) { onSearchInput(el); return; }
  if (el.dataset && el.dataset.calc && el.dataset.key) { onCalcInput(el); return; }
  if (el.dataset && el.dataset.input === 'look-hue' && state.sheet && state.sheet.kind === 'look') {
    state.sheet.look.hue = Number(el.value);
    state.sheet.plain = false;
    applyLook();
    syncLookSheet();
    return;
  }
  if (el.type === 'range') { const out = el.parentElement && el.parentElement.querySelector('output'); if (out) out.textContent = `${out.dataset.prefix || ''}${el.value}${out.dataset.suffix || ''}`; }
  if (el.form && el.form.dataset && el.form.dataset.form) syncFormWhen(el.form);
  if (el.matches('textarea[name="msg"]')) {
    state.drafts[el.form.dataset.chat] = el.value;
    syncComposer(el.form);
    return;
  }
  if (el.name === 'fbnote' && state.sheet && state.sheet.kind === 'feedback') {
    state.fbDraft.note = el.value;
    const send = $app.querySelector('[data-act="fb-send"]');
    if (send) send.disabled = !el.value.trim() || !!state.sheet.busy;
    return;
  }
  if (state.sheet && state.sheet.kind === 'edit-row' && el.name && el.closest('form[data-form="edit-row"]')) { state.sheet.values[el.name] = el.value; return; }
  if (el.dataset.input === 'bind-name') state.sheet.choice[el.dataset.slot].newName = el.value;
  if (el.dataset.input === 'import-paste' && state.sheet && state.sheet.kind === 'import-src') {
    state.sheet.text = el.value;
    const go = $app.querySelector('[data-act="import-paste-go"]');
    if (go) go.disabled = !el.value.trim();
  }
  if (el.dataset.input === 'import-follow' && state.sheet && state.sheet.kind === 'import') state.sheet.follow = el.value;
});

// Long-press (or right-click) an interface tile for its menu.
let pressTimer = null;
const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; };
// Enter sends on a desktop keyboard; on touch devices it is a newline and the button sends.
$app.addEventListener('keydown', (e) => {
  const el = e.target;
  if (e.key === 'Escape' && state.sheet && state.sheet.kind === 'look') { e.preventDefault(); actions['close-sheet'](); return; }
  // The agent sheet is modal: Escape closes it and Tab cycles inside it.
  if (state.sheet && (state.sheet.kind === 'agent-chat' || state.sheet.kind === 'ai-consent')) {
    if (e.key === 'Escape') { e.preventDefault(); actions['close-sheet'](); return; }
    if (e.key === 'Tab') {
      const dlg = $app.querySelector(state.sheet.kind === 'ai-consent' ? '.sheet.ai-consent' : '.sheet.agent-chat');
      const items = dlg ? [...dlg.querySelectorAll('button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled) : [];
      if (!items.length) return;
      const i = items.indexOf(document.activeElement);
      const next = e.shiftKey ? (i <= 0 ? items[items.length - 1] : items[i - 1]) : (i < 0 || i === items.length - 1 ? items[0] : items[i + 1]);
      e.preventDefault();
      next.focus();
      return;
    }
  }
  if (e.key === 'Enter' && el.dataset && el.dataset.search) { e.preventDefault(); el.blur(); return; } // "search" on a phone keyboard closes it
  // Radio groups (choice, rating): arrow keys move the choice, like native radios.
  if (el.matches && el.matches('[role="radio"][data-act="radio-pick"]') && ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
    const items = [...el.closest('[data-radios]').querySelectorAll('[role="radio"]')];
    const i = items.indexOf(el);
    const next = e.key === 'Home' ? items[0] : e.key === 'End' ? items[items.length - 1] : items[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
    e.preventDefault();
    next.focus();
    // Moving onto a star that is already the value would clear it; arrows never clear.
    if (next.getAttribute('aria-checked') !== 'true') actions['radio-pick'](next);
    else next.focus();
    return;
  }
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229 || !el.matches || !el.matches('textarea[name="msg"]')) return;
  if (matchMedia('(pointer: coarse)').matches) return;
  e.preventDefault();
  if (el.form.requestSubmit) el.form.requestSubmit(); else el.form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
});

// Tapping Send, Clear, Copy ... must not take focus (and the keyboard) away from the message box.
$app.addEventListener('mousedown', (e) => { if (e.target.closest('[data-keepfocus]')) e.preventDefault(); });

// The message list is a scroller; scroll events don't bubble, so listen in the capture phase.
$app.addEventListener('scroll', (e) => { if (e.target.classList && e.target.classList.contains('chat')) updateToLatest(); }, true);

// Keep the message box above the on-screen keyboard (iOS standalone PWA, Safari, Android).
$app.addEventListener('focusin', (e) => {
  if (!e.target.matches || !e.target.matches('textarea[name="msg"]')) return;
  const later = () => { window.scrollTo(0, 0); scrollChatBottom(); };
  later();
  setTimeout(later, 120);
  setTimeout(later, 350);
});
// In the edit sheet, keep the field being typed in visible above the keyboard.
$app.addEventListener('focusin', (e) => {
  const el = e.target;
  if (!el.matches || !el.matches('.sheet.edit input')) return;
  const later = () => { window.scrollTo(0, 0); el.scrollIntoView({ block: 'center' }); };
  setTimeout(later, 120);
  setTimeout(later, 350);
});
// In the feedback sheet, keep the note visible above the keyboard.
$app.addEventListener('focusin', (e) => {
  const el = e.target;
  if (!el.matches || !el.matches('.sheet.fb textarea')) return;
  const later = () => { window.scrollTo(0, 0); el.scrollIntoView({ block: 'nearest' }); };
  setTimeout(later, 120);
  setTimeout(later, 350);
});
const vv = window.visualViewport;
function syncKeyboard() {
  if (window.__obKeyboardSim != null) return; // tests simulate a keyboard by setting --kb themselves
  const raw = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
  // A keyboard can only be up while a text field has focus. Small gaps are browser toolbars.
  // (An installed iOS app can keep reporting a gap after the keyboard closes; never keep that.)
  const el = document.activeElement;
  const typing = !!(el && el.matches && el.matches('textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="button"]), select'));
  const kb = !typing || raw < 80 ? 0 : raw;
  const root = document.documentElement;
  root.style.setProperty('--kb', `${kb}px`);
  root.toggleAttribute('data-kb', kb > 0);
  root.toggleAttribute('data-tight', kb > 0 && vv.height < 560);
  if (vv && vv.offsetTop) window.scrollTo(0, 0);
  const ae = document.activeElement;
  if (ae && ae.matches && ae.matches('textarea[name="msg"]')) scrollChatBottom();
}
if (vv) { vv.addEventListener('resize', syncKeyboard); vv.addEventListener('scroll', syncKeyboard); }
// iOS does not always fire a viewport event when the keyboard opens a second time, so after any
// focus change keep re-measuring for a second and a half instead of trusting the events.
let kbPoll = null;
function watchKeyboard() {
  clearInterval(kbPoll);
  let n = 0;
  kbPoll = setInterval(() => { syncKeyboard(); if (++n >= 15) clearInterval(kbPoll); }, 100);
}
$app.addEventListener('focusout', watchKeyboard);
$app.addEventListener('focusin', watchKeyboard);

$app.addEventListener('pointerdown', (e) => {
  const tile = e.target.closest('.tile[data-id]');
  if (!tile) return;
  cancelPress();
  pressTimer = setTimeout(() => {
    suppressUntil = Date.now() + 450;
    actions.menu(tile);
  }, 480);
});
for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'pointermove']) {
  $app.addEventListener(ev, (e) => { if (ev !== 'pointermove' || Math.abs(e.movementX) + Math.abs(e.movementY) > 6) cancelPress(); }, true);
}
$app.addEventListener('contextmenu', (e) => {
  const tile = e.target.closest('.tile[data-id]');
  if (!tile) return;
  e.preventDefault();
  cancelPress();
  actions.menu(tile);
});

// ---------- resume (per-viewer UI state, never data) ----------

const UI_KEY = 'onebase.ui';
function loadUi() {
  try {
    const o = JSON.parse(localStorage.getItem(UI_KEY));
    if (o && typeof o === 'object') {
      const stacks = {};
      if (o.stacks && typeof o.stacks === 'object') {
        for (const [k, st] of Object.entries(o.stacks)) if (Array.isArray(st) && st.every((x) => typeof x === 'string')) stacks[k] = st;
      }
      return { open: typeof o.open === 'string' ? o.open : null, draft: typeof o.draft === 'string' ? o.draft : null, stacks };
    }
  } catch { /* no storage or bad JSON */ }
  return { open: null, draft: null, stacks: {} };
}
const ui = loadUi();
let uiSaved = JSON.stringify(ui);
function syncUi() {
  const v = state.view;
  ui.open = v && v.type === 'iface' ? v.id : null;
  ui.draft = v && v.type === 'new' && v.chat.some((m) => m.role === 'user') ? v.id : null;
  if (ui.open && Array.isArray(v.stack)) ui.stacks[v.id] = [...v.stack];
  const json = JSON.stringify(ui);
  if (json === uiSaved) return;
  uiSaved = json;
  try { localStorage.setItem(UI_KEY, json); } catch { /* storage unavailable */ }
}

// Left swipe that starts within 24px of the right edge opens the drawer; swipe right closes it.
let touch = null;
$app.addEventListener('touchstart', (e) => {
  const t = e.touches[0];
  // A touch that starts on the floating nav (the agent button sits near the edge) never opens the drawer.
  const onNav = !!(e.target && e.target.closest && e.target.closest('.fnav'));
  touch = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, edge: !onNav && t.clientX >= $app.getBoundingClientRect().right - 24 } : null;
}, { passive: true });
$app.addEventListener('touchend', (e) => {
  const st = touch;
  touch = null;
  if (!st || state.block) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - st.x;
  const dy = t.clientY - st.y;
  if (Math.abs(dx) < 50 || Math.abs(dy) > Math.abs(dx)) return;
  if (state.sheet && state.sheet.kind === 'drawer' && dx > 0) actions['close-sheet']();
  else if (!state.sheet && st.edge && dx < 0 && state.view && state.view.type === 'iface') actions.drawer();
}, { passive: true });

// ---------- storage persistence ----------

const isStandalone = () => navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);

async function refreshStorage() {
  const sto = navigator.storage;
  if (!sto || !sto.persisted) { state.storage = { supported: false, persisted: null }; return; }
  try { state.storage = { supported: true, persisted: await sto.persisted() }; } catch { state.storage = { supported: false, persisted: null }; }
}

// Ask once per session after the user has real data worth keeping (first save,
// or on launch of the installed app), or whenever they tap the button.
let askedPersist = false;
async function requestPersistence(fromButton = false) {
  const sto = navigator.storage;
  if (!sto || !sto.persist || state.storage.persisted) { if (fromButton) toast('Not available in this browser'); return; }
  if (askedPersist && !fromButton) return;
  askedPersist = true;
  try {
    const granted = await sto.persist();
    state.storage = { supported: true, persisted: granted };
    if (fromButton) toast(granted ? 'The browser will keep your data' : 'The browser said no for now. Installing the app usually helps');
  } catch (e) {
    console.warn('storage.persist failed', e);
  }
  if (!state.block) render();
}

// ---------- boot ----------

// Re-render only when the save banner changes: an error appears, or a later save clears it.
// A routine "saved" must not re-render: with batched saves it lands ~400 ms after a tap and would
// replace the DOM under the person (e.g. a file picker in the middle of choosing a photo).
let lastSaveStatus = getSaveState().status;
onSaveState((s) => {
  const prev = lastSaveStatus;
  lastSaveStatus = s.status;
  if (s.status === 'error' && s.error instanceof NotOwnerError) { setWritable(false); state.sheet = null; state.block = { kind: 'other-tab', lost: true }; }
  if (s.status === 'error' && s.error instanceof ExistsError) { setWritable(false); state.block = { kind: 'exists' }; }
  if (s.status === 'error' || (s.status === 'saved' && prev === 'error')) render();
});

// Runs whenever this tab becomes the writer (first load, take-over, or the
// other tab closing). The database is (re)read after the claim, so changes the
// previous writer saved are picked up.
async function becomeWriter() {
  setWritable(false);
  try {
    await claimWriter();
    const { fresh } = await openFromStore();
    setWritable(true);
    if (fresh) seed(installInterface);
    else if (!isSeeded()) ensureMeta();
    ensureOriginColumn();
    try { ensureImportTables(); } catch (e) { console.error('import tables', e); }
    state.block = null;
    state.view = null;
    state.sheet = null;
    // Resume the interface that was open, on its saved screen (if it still exists).
    if (ui.open && getIface(ui.open)) state.view = { type: 'iface', id: ui.open, stack: ui.stacks[ui.open] ? [...ui.stacks[ui.open]] : undefined };
    // Or the New interface chat that was open (if it was saved and still exists).
    if (!state.view && ui.draft) { const d = getDraft(ui.draft); if (d) state.view = viewFromDraft(d); }
    await refreshStorage();
    render();
    if (isStandalone()) requestPersistence();
    const shared = await handleShareLanding();
    if (!shared && feedbackConfigured() && inboxConsent() == null) openInboxConsent();
    else syncInBackground();
    restoreShake();
  } catch (e) {
    console.error(e);
    setWritable(false);
    state.block = { kind: 'read-error', message: e.message || String(e) };
    render();
  }
}

const writerLock = createWriterLock({
  granted: () => { becomeWriter(); },
  busy: () => { setWritable(false); state.block = { kind: 'other-tab', lost: false }; render(); },
  lost: () => { setWritable(false); state.sheet = null; state.block = { kind: 'other-tab', lost: true }; render(); },
});

addEventListener('online', () => { if (!state.block) render(); syncInBackground(); });
addEventListener('offline', () => { if (!state.block) render(); });

async function boot() {
  render();
  try {
    await loadSql();
  } catch (e) {
    console.error(e);
    $app.innerHTML = `<div class="boot-error"><h2>OneBase couldn't start</h2><p>${esc(e.message || e)}</p></div>`;
    return;
  }
  writerLock.start();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('service worker not registered', e));
}
boot();
