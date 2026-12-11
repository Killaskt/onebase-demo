// Scoring for an evaluation run (tests/eval/run.mjs output): pure helpers, no browser, no fs.
// Used by tests/eval/score.mjs. Structure is read generically, so block types added later (Toolkit v2: row, grid,
// section, ...) are walked and counted without changes here.
import { validateSpec, screensOf, homeScreenId } from '../../js/spec.js';
import { lintSpec, shapesOf } from '../../js/lint.js';

// Keys that usually hold child nodes, walked first and in this order so signatures do not depend on how a spec
// happens to order its keys. Any other key holding a typed object (or an array of them) is walked after, by name.
const CHILD_KEYS = ['blocks', 'children', 'template', 'groupTemplate', 'tiles', 'cells', 'pages', 'items', 'sections', 'columns'];
const MAX_DEPTH = 16;

const isNode = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && typeof v.type === 'string' && v.type !== '';
const nodesIn = (v) => (Array.isArray(v) ? v.filter(isNode) : isNode(v) ? [v] : []);

// The typed child nodes of a node, in a stable order.
export function childNodes(node) {
  if (!node || typeof node !== 'object') return [];
  const rest = Object.keys(node).filter((k) => !CHILD_KEYS.includes(k)).sort();
  return [...CHILD_KEYS, ...rest].flatMap((k) => (k in node ? nodesIn(node[k]) : []));
}

// "type" or "type>child" or "type>(a,b)": the node's type and its nested types, names and labels ignored.
export function nodeSignature(node, depth = 0) {
  const kids = depth >= MAX_DEPTH ? [] : childNodes(node);
  if (!kids.length) return node.type;
  const inner = kids.map((k) => nodeSignature(k, depth + 1));
  return `${node.type}>${inner.length === 1 ? inner[0] : `(${inner.join(',')})`}`;
}

// Every node of a spec (screen blocks and everything nested in them), depth first.
export function allNodes(spec) {
  const out = [];
  const go = (n, depth) => {
    out.push(n);
    if (depth < MAX_DEPTH) for (const k of childNodes(n)) go(k, depth + 1);
  };
  for (const s of screensOf(spec)) for (const b of nodesIn((s && s.blocks) || [])) go(b, 0);
  return out;
}

const homeScreen = (spec) => {
  const id = homeScreenId(spec);
  return screensOf(spec).find((s) => s && s.id === id) || screensOf(spec)[0] || { blocks: [] };
};
const tabList = (spec) => (spec && Array.isArray(spec.tabs) ? spec.tabs.filter((t) => t && typeof t === 'object') : []);
const styleName = (v) => (typeof v === 'string' ? v : v && typeof v === 'object' ? String(v.style || v.type || v.kind || 'custom') : null);

// The home screen's header: an explicit header (screen or app level, Toolkit v2) or today's look band / plain title.
export function headerStyle(spec) {
  const explicit = styleName(homeScreen(spec).header) || styleName(spec && spec.header);
  if (explicit) return explicit;
  return spec && spec.look && typeof spec.look === 'object' ? 'band' : 'plain';
}

// A short, stable description of the home screen's structure (never its names), e.g.
// "tabs:3|header:plain|stats,button,list". Two apps laid out the same way get the same string.
export function homeSignature(spec) {
  if (!spec || typeof spec !== 'object') return 'none';
  const parts = [`tabs:${tabList(spec).length}`, `header:${headerStyle(spec)}`];
  const nav = styleName(spec.nav) || styleName(spec.navigation);
  if (nav) parts.push(`nav:${nav}`);
  const blocks = nodesIn(homeScreen(spec).blocks || []);
  parts.push(blocks.length ? blocks.map((b) => nodeSignature(b)).join(',') : 'empty');
  return parts.join('|');
}

// An order-free view (Review 1 item 9): the tab count, the header and the SET of node types anywhere on the home
// screen (hero included), sorted. "stats,button,list" and "stats,list,button" are one layout here, as they are to the
// eye; a home that adds a grid of numbers or a matrix is a different one.
export function typeSetSignature(spec) {
  if (!spec || typeof spec !== 'object') return 'none';
  const home = homeScreen(spec);
  const types = new Set();
  const go = (n, depth) => { types.add(n.type); if (depth < MAX_DEPTH) for (const k of childNodes(n)) go(k, depth + 1); };
  for (const b of [...nodesIn(home.hero), ...nodesIn(home.blocks || [])]) go(b, 0);
  return `tabs:${tabList(spec).length}|header:${headerStyle(spec)}|${types.size ? [...types].sort().join(',') : 'empty'}`;
}

// homeSignature with runs of the same block type collapsed ("stats,stats,button" -> "stats,button"): a coarser view
// of "looks the same", so two stat rows instead of one do not count as a different layout.
export function coarseSignature(spec) {
  const sig = homeSignature(spec);
  const cut = sig.lastIndexOf('|');
  const blocks = splitTop(sig.slice(cut + 1)).filter((b, i, all) => i === 0 || b !== all[i - 1]);
  return `${sig.slice(0, cut + 1)}${blocks.join(',')}`;
}
// Splits "a,b>(c,d),e" at top-level commas only.
function splitTop(s) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    cur += ch;
  }
  out.push(cur);
  return out;
}

// The tab labels, lower-cased and sorted ([] when there are no tabs).
export function tabLabelSet(spec) {
  return tabList(spec).map((t) => String(t.label || '').trim().toLowerCase()).filter(Boolean).sort();
}

const blockTypesOf = (spec) => [...new Set(allNodes(spec).map((n) => n.type))].sort();

// How different a set of apps look: [{ slug, spec }] -> distinct home layouts, shared tab sets and block types.
export function distinctness(specs) {
  const perApp = specs.filter((x) => x && x.spec).map(({ slug, spec }) => ({
    slug,
    screens: screensOf(spec).length,
    blocks: screensOf(spec).reduce((n, s) => n + nodesIn((s && s.blocks) || []).length, 0),
    blockTypes: blockTypesOf(spec),
    signature: homeSignature(spec),
    coarse: coarseSignature(spec),
    typeSet: typeSetSignature(spec),
  }));
  const bySig = new Map();
  for (const a of perApp) bySig.set(a.signature, [...(bySig.get(a.signature) || []), a.slug]);
  const groups = [...bySig].map(([signature, slugs]) => ({ signature, slugs })).sort((a, b) => b.slugs.length - a.slugs.length || a.signature.localeCompare(b.signature));
  const byTabs = new Map();
  for (const { slug, spec } of specs.filter((x) => x && x.spec)) {
    const labels = tabLabelSet(spec);
    if (!labels.length) continue;
    const key = JSON.stringify(labels);
    byTabs.set(key, [...(byTabs.get(key) || []), slug]);
  }
  const sharedTabSets = [...byTabs].filter(([, slugs]) => slugs.length > 1).map(([key, slugs]) => ({ labels: JSON.parse(key), slugs }));
  const byLabel = new Map();
  for (const { slug, spec } of specs.filter((x) => x && x.spec)) for (const l of new Set(tabLabelSet(spec))) byLabel.set(l, [...(byLabel.get(l) || []), slug]);
  const sharedTabLabels = [...byLabel].filter(([, slugs]) => slugs.length > 1).map(([label, slugs]) => ({ label, slugs }))
    .sort((a, b) => b.slugs.length - a.slugs.length || a.label.localeCompare(b.label));
  return {
    apps: perApp.length,
    layouts: bySig.size,
    coarseLayouts: new Set(perApp.map((a) => a.coarse)).size,
    typeSetLayouts: new Set(perApp.map((a) => a.typeSet)).size,
    groups,
    sharedTabSets,
    sharedTabLabels,
    blockTypesUsed: [...new Set(perApp.flatMap((a) => a.blockTypes))].sort(),
    perApp,
  };
}

const gapText = (g) => (typeof g === 'string' ? g : g && typeof g === 'object' ? String(g.text || g.gap || g.what || JSON.stringify(g)) : String(g));

// One row of the scorecard for a prompt and its saved output (`data` may be undefined when nothing was saved).
export function scoreEntry(p, data) {
  const row = {
    slug: p.slug, prompt: p.prompt || (data && data.prompt) || '', status: 'missing', valid: false, errors: 0, lint: 0,
    screens: 0, blocks: 0, tabs: 0, signature: null, gaps: [], ideal: p.ideal || null, needs: p.needs || [], idealScore: null, note: '',
  };
  if (!data) { row.note = 'no output file'; return row; }
  row.gaps = (Array.isArray(data.gaps) ? data.gaps : []).map(gapText);
  if (data.failed || !data.spec) {
    row.status = 'failed';
    row.errors = Array.isArray(data.errors) ? data.errors.length : 0;
    row.note = String(data.reply || (data.errors && data.errors[0]) || 'no spec').slice(0, 120);
    return row;
  }
  const spec = data.spec;
  const errs = validateSpec(spec);
  // As run.mjs: an edit prompt is linted with no shapes, a fresh one with the shapes its brief names.
  const lint = lintSpec(spec, { shapes: p.edit ? [] : shapesOf(data.brief) });
  Object.assign(row, {
    status: 'ok', valid: errs.length === 0, errors: errs.length, lint: lint.length,
    screens: screensOf(spec).length,
    blocks: screensOf(spec).reduce((n, s) => n + nodesIn((s && s.blocks) || []).length, 0),
    tabs: tabList(spec).length, signature: homeSignature(spec), note: String(errs[0] || lint[0] || ''),
  });
  return row;
}

// entries: [{ slug, data }] read from the output folder; prompts: the prompt list the run used.
// Rows follow the prompt order; outputs with no matching prompt are scored after them.
export function scoreRun(entries, prompts) {
  const bySlug = new Map(entries.map((e) => [e.slug, e.data]));
  const known = new Set(prompts.map((p) => p.slug));
  const extra = entries.filter((e) => !known.has(e.slug)).map((e) => ({ slug: e.slug, prompt: (e.data && e.data.prompt) || '' }));
  const rows = [...prompts, ...extra].map((p) => scoreEntry(p, bySlug.get(p.slug)));
  const okSpecs = rows.filter((r) => r.status === 'ok').map((r) => ({ slug: r.slug, spec: bySlug.get(r.slug).spec }));
  return {
    rows,
    summary: {
      prompts: rows.length,
      produced: rows.filter((r) => r.status === 'ok').length,
      valid: rows.filter((r) => r.valid).length,
      lintClean: rows.filter((r) => r.valid && r.lint === 0).length,
      failed: rows.filter((r) => r.status === 'failed').length,
      missing: rows.filter((r) => r.status === 'missing').length,
      gaps: rows.reduce((n, r) => n + r.gaps.length, 0),
    },
    distinctness: distinctness(okSpecs),
  };
}

// ---- sample data for screenshots ----

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const daysBefore = (now, days) => { const d = new Date(now.getTime()); d.setDate(d.getDate() - days); return d; };

// The value of column `c` for sample row i (0-based). Dates fall within the last 30 days, numbers in small ranges.
export function sampleValue(c, i, { now = new Date(), refIds = {}, index = 0 } = {}) {
  const day = (i * 4 + index) % 30;
  switch (c && c.kind) {
    case 'date': return ymd(daysBefore(now, day));
    case 'datetime': { const d = daysBefore(now, day); d.setHours(7 + ((i * 5 + index) % 13), (i * 17) % 60, 0, 0); return `${ymd(d)}T${hm(d)}`; }
    case 'number': return 1 + ((i * 7 + index * 3) % 20);
    case 'duration': return 300 * (1 + ((i * 3 + index) % 12));
    case 'boolean': return (i + index) % 2 === 0 ? 1 : 0;
    case 'choice': return Array.isArray(c.options) && c.options.length ? c.options[i % c.options.length] : null;
    case 'text': return `Sample ${i + 1}`;
    case 'ref': { const ids = refIds[c.to] || []; return ids.length ? ids[i % ids.length] : null; }
    default: return null;
  }
}

// n plausible rows for a need, keyed by column. refIds maps a slot to the ids its rows got (refs point at them).
// A flow's end is set 45 minutes after its start, so sample sessions read as finished, never as running.
export function sampleRows(need, n, { now = new Date(), refIds = {} } = {}) {
  const cols = (need && Array.isArray(need.columns) ? need.columns : []).filter((c) => c && typeof c.key === 'string');
  const flow = need && need.flow && typeof need.flow === 'object' ? need.flow : null;
  return Array.from({ length: n }, (_, i) => {
    const row = {};
    cols.forEach((c, index) => { row[c.key] = sampleValue(c, i, { now, refIds, index }); });
    if (flow && flow.start && flow.end && typeof row[flow.start] === 'string') {
      const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(row[flow.start]);
      if (m) { const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5] + 45); row[flow.end] = `${ymd(d)}T${hm(d)}`; }
    }
    return row;
  });
}

// The needs ordered so every slot comes after the slots its refs point at (cycles keep their original order).
export function seedOrder(needs) {
  const list = (Array.isArray(needs) ? needs : []).filter((n) => n && typeof n.slot === 'string');
  const slots = new Set(list.map((n) => n.slot));
  const deps = (n) => (n.columns || []).filter((c) => c && c.kind === 'ref' && slots.has(c.to) && c.to !== n.slot).map((c) => c.to);
  const out = [];
  const done = new Set();
  const visiting = new Set();
  const visit = (n) => {
    if (done.has(n.slot) || visiting.has(n.slot)) return;
    visiting.add(n.slot);
    for (const d of deps(n)) visit(list.find((x) => x.slot === d));
    visiting.delete(n.slot);
    done.add(n.slot);
    out.push(n);
  };
  list.forEach(visit);
  return out;
}

// ---- report formatting ----

const yn = (b) => (b ? 'yes' : 'no');
const cell = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' ');

// The scorecard as plain text lines for the terminal.
export function formatTable(result) {
  const { rows, summary, distinctness: d } = result;
  const lines = [`${'slug'.padEnd(16)} ${'status'.padEnd(7)} valid  err  lint  scr  blk  tabs  gaps  home signature`];
  for (const r of rows) {
    lines.push(`${r.slug.slice(0, 16).padEnd(16)} ${r.status.padEnd(7)} ${yn(r.valid).padEnd(5)} ${String(r.errors).padStart(4)} ${String(r.lint).padStart(5)} ${String(r.screens).padStart(4)} ${String(r.blocks).padStart(4)} ${String(r.tabs).padStart(5)} ${String(r.gaps.length).padStart(5)}  ${r.signature || r.note}`);
  }
  lines.push('', `${summary.valid}/${summary.prompts} valid, ${summary.lintClean} lint-clean, ${summary.failed} failed, ${summary.missing} missing, ${summary.gaps} gaps reported.`);
  lines.push(...formatDistinctness(d));
  return lines;
}

export function formatDistinctness(d) {
  const lines = [`Distinctness: ${d.layouts} home layouts across ${d.apps} apps (${d.coarseLayouts} when repeated block types are merged, ${d.typeSetLayouts} by the order-free set of node types).`];
  for (const g of d.groups.filter((x) => x.slugs.length > 1)) lines.push(`  same layout (${g.slugs.length}): ${g.slugs.join(', ')}  [${g.signature}]`);
  if (d.sharedTabSets.length) for (const t of d.sharedTabSets) lines.push(`  same tabs (${t.slugs.length}): ${t.slugs.join(', ')}  [${t.labels.join(', ')}]`);
  else lines.push('  no tab set is shared by two apps.');
  if (d.sharedTabLabels.length) lines.push(`  tab labels in 2+ apps: ${d.sharedTabLabels.map((t) => `${t.label} (${t.slugs.length})`).join(', ')}`);
  lines.push(`  block types used (${d.blockTypesUsed.length}): ${d.blockTypesUsed.join(', ')}`);
  return lines;
}

// The markdown report: a table, the distinctness summary and, per prompt, what the human reads and scores.
export function renderMarkdown(result, { label = 'run', dir = '', date = new Date().toISOString().slice(0, 10), shots = false } = {}) {
  const { rows, summary, distinctness: d } = result;
  const out = [`# Eval score: ${label}`, '', `Date: ${date}${dir ? `. Run folder: \`${dir}\`` : ''}.`, ''];
  out.push(`${summary.valid}/${summary.prompts} valid, ${summary.lintClean} lint-clean, ${summary.failed} failed, ${summary.missing} missing, ${summary.gaps} gaps reported.`, '');
  out.push('| Prompt | Status | Valid | Errors | Lint | Screens | Blocks | Tabs | Gaps | Ideal (0-3) |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of rows) out.push(`| ${cell(r.slug)} | ${r.status} | ${yn(r.valid)} | ${r.errors} | ${r.lint} | ${r.screens} | ${r.blocks} | ${r.tabs} | ${r.gaps.length} |  |`);
  out.push('', '## Distinctness', '', ...formatDistinctness(d).map((l) => (l.startsWith('  ') ? `- ${l.trim()}` : l)), '');
  out.push('| Home signature | Apps |', '| --- | --- |');
  for (const g of d.groups) out.push(`| \`${cell(g.signature)}\` | ${cell(g.slugs.join(', '))} |`);
  out.push('', '## Per prompt', '');
  for (const r of rows) {
    out.push(`### ${r.slug}`, '', `> ${cell(r.prompt)}`, '');
    out.push(`- Status: ${r.status}${r.status === 'ok' ? `, ${r.valid ? 'valid' : `invalid (${r.errors} errors)`}, lint ${r.lint}` : ''}${r.note ? `. ${cell(r.note)}` : ''}`);
    if (r.signature) out.push(`- Home: \`${cell(r.signature)}\``);
    out.push(`- Ideal: ${r.ideal ? cell(r.ideal) : '(none given)'}`);
    out.push(`- Needs: ${r.needs.length ? r.needs.map(cell).join(', ') : '(none given)'}`);
    out.push(`- Gaps: ${r.gaps.length ? r.gaps.map(cell).join('; ') : 'none reported'}`);
    if (shots && r.status === 'ok' && r.valid) out.push(`- Shots: shots/${r.slug}-light.png, shots/${r.slug}-dark.png`);
    out.push('', 'Ideal match (0-3):', '');
  }
  return `${out.join('\n')}\n`;
}

// --dir, --prompts, --shots, --label from argv. Optional (only present when given): --out (where score files and shots
// go, default the run folder), --seed realistic|sample, --today YYYY-MM-DD (the date the shots pretend it is), --model
// (a name saved with the run: haiku, sonnet, opus), --reqs-md (also write the requirements report to this file) and
// --dark (also a dark home shot).
export function parseArgs(argv) {
  const opts = { dir: null, prompts: 'north', shots: false, label: 'baseline' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--shots') opts.shots = true;
    else if (a === '--dark') opts.dark = true;
    else if (['--dir', '--prompts', '--label'].includes(a) && i + 1 < argv.length) opts[a.slice(2)] = argv[++i];
    else if (['--out', '--seed', '--today', '--model'].includes(a) && i + 1 < argv.length) opts[a.slice(2)] = argv[++i];
    else if (a === '--reqs-md' && i + 1 < argv.length) opts.reqsMd = argv[++i];
  }
  if (!['north', 'legacy', 'subset'].includes(opts.prompts)) throw new Error(`--prompts must be north, legacy or subset (got ${opts.prompts}).`);
  if (!/^[A-Za-z0-9._-]+$/.test(opts.label)) throw new Error('--label may use letters, digits, dot, dash and underscore only.');
  if (opts.seed && !['realistic', 'sample'].includes(opts.seed)) throw new Error(`--seed must be realistic or sample (got ${opts.seed}).`);
  if (opts.today && !/^\d{4}-\d{2}-\d{2}$/.test(opts.today)) throw new Error('--today must look like 2026-12-11.');
  if (opts.model && !/^[A-Za-z0-9._-]+$/.test(opts.model)) throw new Error('--model may use letters, digits, dot, dash and underscore only.');
  return opts;
}
