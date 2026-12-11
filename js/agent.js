// The agent: turns a conversation into a spec. With an API key it calls Claude;
// without one it falls back to scripted sessions so the demo works offline.
// It is only ever given the table schema and the user's messages. Never rows.
import { validateSpec, screensOf, allBlocks, pieceTypes, TIERS, tierRefuses } from './spec.js';
import { trainingLog } from './seed.js';
import { lintSpec, shapesOf, addMinVersion, isHint, requirementErrors } from './lint.js';
import { GENERAL_CHECKLIST, pickRecipes, formatRecipes } from './recipes.js';
import { pickExamples, formatExample } from './examples.js';
import { aiEndpoint } from './ai-config.js';
import { needsFallback } from './edit-guard.js';
import { recordAiUsage, markFreeCapped, noteFreeReply } from './ai-usage.js';

const KEY_STORE = 'onebase.apiKey';
// Pasted keys can carry invisible characters (zero-width spaces, line breaks,
// non-breaking spaces). Any non-ASCII character in a header makes fetch() throw
// a TypeError before the request is sent, so strip them on save and on read.
const cleanKey = (k) => String(k || '').replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, '');
export const getKey = () => { try { return cleanKey(localStorage.getItem(KEY_STORE)); } catch { return ''; } };
export const setKey = (k) => { try { const c = cleanKey(k); c ? localStorage.setItem(KEY_STORE, c) : localStorage.removeItem(KEY_STORE); } catch { /* private mode */ } };

// Models the user can pick in the chat. The choice applies from the next message. The free server
// accepts only models priced in ops_config.model_prices and charges each at its own price.
export const MODELS = [
  { id: 'claude-sonnet-5-5', label: 'Sonnet', note: 'balanced' },
  { id: 'claude-opus-5-5', label: 'Opus', note: 'best, costs more' },
  { id: 'claude-haiku-5-5', label: 'Haiku', note: 'fastest, cheapest' },
];
const MODEL_STORE = 'onebase.model';
export const getModel = () => {
  try { const m = localStorage.getItem(MODEL_STORE); if (MODELS.some((x) => x.id === m)) return m; } catch { /* private mode */ }
  return MODELS[0].id;
};
// Free building (the owner's key, capped per device): since 0.18.2 new apps AND edits use Sonnet (Haiku could not use the
// same tools under the 0.18 rules and changed apps in bad ways). A Sonnet edit costs roughly 15-20x a Haiku edit; prompt
// caching on the server makes back-to-back edits cheaper. Free edits go through the normal run() flow (validate, lint,
// repair). The Haiku-first path with the guard in js/edit-guard.js and one redo on FREE_FALLBACK only runs when
// FREE_MODELS.edit is set to something else (the eval scripts do). Opus and the free choice need your own key.
export const FREE_MODELS = { new: 'claude-sonnet-5-5', edit: 'claude-sonnet-5-5' };
export const FREE_FALLBACK = 'claude-sonnet-5-5';
export const freeModelFor = (kind) => FREE_MODELS[kind] || FREE_MODELS.new;
// 0.18.0: the toolkit tier of a model id (docs/build-instructions.md section 2): the validator refuses pieces outside it
// for a fresh build or edit from that model. Unknown ids get no tier (everything allowed).
export function tierOfModel(id) {
  const m = String(id || '').toLowerCase();
  if (/^claude-haiku/.test(m)) return 'haiku';
  if (/^claude-sonnet/.test(m)) return 'sonnet';
  if (/^claude-opus/.test(m) || /fable/.test(m)) return 'opus';
  return null;
}
// Short name of a model id for the UI: "Haiku", "Sonnet", "Opus".
export const modelLabel = (id) => { const m = MODELS.find((x) => x.id === id); return m ? m.label : String(id || ''); };
export const setModel = (m) => { if (!MODELS.some((x) => x.id === m)) return; try { localStorage.setItem(MODEL_STORE, m); } catch { /* private mode */ } };

// ---------- free AI through the OneBase server ----------
const DEVICE_STORE = 'onebase.deviceId';
// A random id for this device, created once. It only counts free builds per day; it is hashed server side.
export function deviceId() {
  try {
    let id = localStorage.getItem(DEVICE_STORE);
    if (!id) {
      id = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() : `d${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
      localStorage.setItem(DEVICE_STORE, id);
    }
    return id;
  } catch { return ''; }
}
// True when someone without their own key can still build through the server.
export const serverAvailable = () => !!aiEndpoint();

const SERVER_ERRORS = {
  rate_limited: 'Free builds are used up for today on this device. Add your own key in the key settings to keep going, or come back tomorrow.',
  model_not_allowed: 'Free building does not offer that model. Add your own key in the key settings to use it.',
  device_cap: 'You have used this month\'s free building on this device. Add your own key in the key settings to keep going, or it resets on the 1st of next month.',
  over_budget: 'Free building is paused for today. Add your own key to keep going, or try again tomorrow.',
  paused: 'AI building is paused right now. Your apps and data work as normal.',
  prompt_not_allowed: 'This version of OneBase needs an update. Reload the app.',
};

// 0.18.0 stage 3: the builder's instructions, one fixed system prompt per toolkit tier (docs/build-instructions.md
// sections 1, 2 and 4). Every tier reads the same requirements, reply format and spec reference; each gets the pieces of
// its own tier only. Which pieces a tier may use comes from js/spec.js (tierRefuses, the list the validator checks), so
// the text can't drift from the gate: a piece's line is left out of a tier's prompt exactly when the validator refuses it
// there. Each tier's prompt is one fixed string (cached, with its own hash); today's date, the picked examples and the
// current app go in the request.
const allowedIn = (tier, type) => !tierRefuses(tier).includes(type);
// Lines whose `uses` are all allowed in the tier, joined.
const gated = (tier, items, sep) => items.filter((x) => (x.uses || []).every((t) => allowedIn(tier, t))).map((x) => x.text).join(sep);

const HEAD = `You design small data interfaces for OneBase, a phone app where all of a user's data lives in one SQLite database on their device. An interface is a declarative JSON spec the app renders as a small app. You never write code, SQL or HTML, and never see rows: you get table and column names only.

A short request ("workout tracker") must come back better than typed: decide what a good app of that kind has and build it.

Every app you build gives the person these 12 things. They fix what the person gets, not how it looks: the header, colours, layout and number of screens are yours to choose for the request.
1. Answer first: home answers the person's main question at a glance from their own data (what is left, what is due, today's ticks, the trend).
2. One main action, one tap from home and easy to find: a primary button, a short form or quick_add, or a one-tap control on the rows.
3. The full loop for everything it stores: each kind of entry can be added, seen, fixed and deleted in the app. A table the person manages gets "access": "delete" and a list with "edit": true (tap a row to change it; its sheet has Delete), or toggles, steppers and actions on its rows.
4. Never lost: every screen is reachable from home, and with two or more places besides home there are tabs. The app draws Back.
5. Every action confirms and can be undone: the app does this for saves, edits and deletes.
6. A useful first open: with no rows, each part says what to do ("empty": "No jobs yet. Tap New job to add one.").
7. Fast entry: the fewest fields, with sensible defaults (date fields start at today; "default"; $last).
8. Readable on a phone: short labels and names, nothing that needs sideways scrolling.
9. Numbers you can trust: every figure says its unit and, when it covers one, its period ("Spent this month", "Km this week", a "unit").
10. Honest about limits: say what it can't do yet, and list it in <gaps>.
11. Say each thing once, do each thing one way: no figure twice on a screen, one way to add each kind of entry.
12. What matters fits on the first screen: home is neither one lone block nor several screens long; what needs attention comes first, and detail goes on other screens or tabs.

For a NEW interface reply in this order: (1) a <brief>...</brief> section, never shown to the user, about 120 words: "Shape: ..." and why (from the user's words); who it is for; records and how they relate; 3-5 intents; what home answers and its main action; the other screens; smart defaults; what is out of scope. (2) The user-facing reply: plain text, no markdown, 2-3 sentences: what you built, the key assumptions in plain words ("I assumed you train in sessions of several exercises"), then one short sentence inviting corrections. (3) exactly one \`\`\`json fenced block holding the COMPLETE spec. For edits write no brief: one or two short sentences, then the complete spec. If the user only asks a question, answer it and send no JSON.
After the reply and before the JSON (or at the end when there is no JSON) add <next>2 to 4 lines</next>: each a short, concrete follow-up request the user could tap, in the user's voice, specific to this app and what the pieces below can do. No numbering.
Also add <gaps>one short line per thing the user asked for that this vocabulary cannot do</gaps> (e.g. "a reminder a week after applying"); omit it when there is nothing. If something cannot be built, say in the reply what is stopping it and which piece or ability is missing.`;

const shapeOf = (tier) => {
  const none = allowedIn(tier, 'text');
  return `Spec shape:
{
  "name": string, "icon": one emoji, "description": one short sentence,
  "look": {"hue": 0-359, "mood", "surface", "shape", "density"},
  "needs": [ { "slot": identifier, "label": string, "access": "read" | "write" | "delete", "flow"?: {"start": datetimeCol, "end": datetimeCol, "screen": screenId | null},
               "columns": [ { "key": identifier, "kind": "date" | "datetime" | "number" | "text" | "boolean" | "choice" | "duration" | "ref" | "tags" | "longtext" | "time" | "weekday", "label": string, "format"?: "currency" | "stars", "to"?: slot, "options"?: [2-12 short strings, choice only], "whole"?: true, "default"?: literal } ] } ],
  "tabs"?: [ {"screen": screenId, "label": short text, "icon": one emoji}, ... ],
  "screens": [ { "id": identifier, "title": string, "header"?: "band" | "compact" | "hero"${none ? ' | "none"' : ''}, "hero"?: node, "present"?: "sheet", "blocks": [ node, ... ] }, ... ]
}
screens: 1 to 8, the first is home; ids unique (not "back"); each has a title and 1 to 8 blocks. tabs: a bottom bar of 2 to 5 distinct screens, the first is home. header: band (the default: a coloured band with the date, the title and the screen's primary button), hero (that band with "hero": one hero_number shown big), compact (a plain title row; the primary button stays where it is)${none ? ', none (no header: start with a text of role display)' : ''}. present "sheet" opens a screen as a sheet over the one below (a short add form; not home, not a tab).
look: every NEW app gets one fitting its purpose. hue: sport 10-30, cooking 40-70, calm logs 130-160, money 160-190, sleep/focus 220-260, personal 280-330. mood: calm (everyday), bold (energetic: workouts, games), dark (night, money, focus). surface: sheet; cards for a dashboard home; flat for reading lists. shape: soft; sharp for sport and tools. density: compact for many rows, roomy for few. Edits keep it unless asked; "make it darker" changes only look.
A need is a table slot the user binds to one of their tables at install time; "needs": [] when nothing is stored (a pure calculator). access: "read" shows rows (a table another app fills), "write" adds and edits them, "delete" also deletes them (on every slot the delete reaches, children too). When the user's schema has a suitable table, use its name as the slot and its column names as keys. Never use "id" as a key or bake in personal values (goal targets, places).
Parent and child records: a "ref" column ("kind":"ref","to":"workouts") holds the id of a row in another slot; scope fills it in, it is never a form field. A "flow" makes a slot's rows start/finish records (a workout, a trip): the open one is the newest row whose end is empty. A child slot with a ref to a flow slot may have its own flow with "screen":null (an exercise in a workout). A row may hold two refs (a set has a workout and an exercise). Kinds: datetime for timestamps (forms default it to now); choice for a fixed set of categories (type, mood, status) instead of free text; duration for lengths of time (seconds, typed as minutes or m:ss); "whole":true on counts (reps, pages) for the number keypad; "default" pre-fills steppers and $last; tags for several labels per row (where op "has"); longtext for notes and entries; time a clock time (HH:MM); weekday 1-7, Monday first (weekly repeats, entered once).`;
};

const BLOCKS = `Blocks (every "slot" and column key must be declared in needs):
- {"type":"form","slot","title","submit","fields":[{"col","label","placeholder"?,"min"?,"max"?,"step"?,"options"?:[string],"suggest"?:true,"optional"?:true,"when"?,"control"?:"stepper"|"rating"|"slider"}],"then"?:screenId|"back","scope"?:"open"|"row","stamp"?:[dateCols]}  adds a row; fields are required unless optional; date fields start at today and stamp fills a left-out date with now; then navigates after saving. A choice shows as a switch or chips. control on a number: stepper (-/+), rating (1-5 stars; the column may set "format":"stars"), slider (min and max; 1-10 scales like mood)
- {"type":"stats","slot","title"?,"items":[{"label","agg":"avg"|"max"|"min"|"sum"|"count","col"} or {"label","calc":"streak"|"days_since","of":slot,"col":dateCol}],"scope"?,"where"?,"range"?}  col is a number or duration column, none for count; at most 3 items; streak = days in a row with a row, days_since = days since the newest
- {"type":"chart","slot","title","kind":"line"|"bar","x":column,"y":numberCol,"groupBy"?:"value"|"month","agg"?,"goal"?:VALUE,"projection"?:true,"by"?:dateVALUE,"where"?,"range"?}  without groupBy x is a date column, one point per row; groupBy "value" groups a text x (biggest first), "month" a date x; grouped charts need agg (no y with count). goal draws a goal line, projection a dashed trend to "by" with an "on track" sentence (ungrouped line only)
- {"type":"list","slot","title","cols":{"title"?,"subtitle"?,"value"?:column},"sort":{"col","dir":"asc"|"desc"},"filter"?:null|{"col","value"},"limit":1-200,"rule"?:true,"open"?:screenId,"edit"?:true,"reorder"?:numberCol,"share"?:{"line":"{col} · {col}","date"?:"D MMM"|"ddd D MMM"|...,"title"?},"scope"?,"where"?,"range"?}  edit:true: tap a row to change it, or delete it with "delete" access (children too; with open, a pencil edits); open: a tapped row opens that screen for the row; rule:true: the user edits sort and filter; reorder: the user drags rows into their own order (priorities, a queue), stored in that number column, instead of sort; share: a Share button sends the rows as text
- {"type":"button","label","style":"primary"|"secondary"|"link"} plus "to":screenId|"back", or "action":"start"|"finish" with a flow "slot" (start adds a row and opens the flow screen; finish ends the open flow and goes home); primary is the one filled main action, secondary outlined, link a menu row
- {"type":"filter","slot","col","periods"?:[...]}  narrows every stats, chart and list of that slot on the screen: a text, choice or tags col gives "All" plus chips; a date col gives a period switch with "periods": 2 to 5 of today, week, month, year, last7, last30, last90, all
- {"type":"search","slot","cols":[1-4 text, choice, tags or longtext columns],"placeholder"?}  narrows the lists, collections and stats of that slot on the screen
- {"type":"calculator","title"?,"inputs":[1-8 {"key","label","kind"?:"number"|"currency"|"percent"|"whole","default"?,"min"?,"max"?,"step"?,"control"?:"field"|"stepper"|"slider"}],"outputs":[1-8 {"key"?,"label","expr","format"?,"big"?:true,"note"?}],"save"?:{"slot","label"?,"cols":{key:numberCol},"stamp"?:datetimeCol}}  live answers from typed numbers; nothing is saved unless the user taps save. expr: + - * / ^ ( ) min max round(x,digits) floor ceil abs sqrt pow over input keys and earlier outputs; a percent input is the number as typed ("buy * (1 + gain / 100)"). The user's own numbers go in default.
- {"type":"timer","from":datetimeCol,"seconds"?,"label"?} counts up from that column of the open flow row or the enclosing row; with seconds a countdown that a "stamp" action on the column restarts (a rest timer). {"type":"progress","label","value":column or calc,"goal":number or column} a bar toward a goal. {"type":"note","text"}
where: up to 3 conditions [{"col","op":"eq"|"ne"|"gt"|"gte"|"lt"|"lte"|"has","value"}], all must hold (gt..lte on numbers and dates, has on tags). range: {"col":dateCol,"period":"today"|"week"|"month"|"year"|"last7"|"last30"|"last90"} keeps only that period (weeks start Monday). No formulas: computed values come from calc and VALUE.
calc (in a card or line title, subtitle, value or badge, or a progress value; "label" up to 16 chars, "unit" up to 8): rollups over the enclosing row's children {"calc":"count"|"sum"|"avg"|"min"|"max"|"latest","of":childSlot,"col"?,"where"?,"range"?}, {"calc":"volume","of":childSlot,"a":col,"b":col} (sum of a times b); row values {"calc":"product"|"diff","a","b"}, {"calc":"elapsed","from","to"?}; {"calc":"streak"|"days_since","of":slot,"col":dateCol,"where"?}.
scope: "open" makes a form, list, stats or collection follow the open flow of the ref's target slot (a form fills the ref in); "row" follows the row a screen was opened for: on the slot's own screen that row, on a child slot its children.
- {"type":"collection","slot","title"?,"scope"?:"open"|"row"|"parent","sort":{"col","dir"} or {"by":VALUE,"dir"},"where"?,"range"?,"limit"?:1-50,"empty"?:text,"layout"?:"stack"|"row"|"grid"|"scroller","columns"?:2-4,"groupBy"?:column,"groupTemplate"?:card,"template":node}  repeats the template per row; scope "parent" inside a template is the enclosing row's children. groupBy adds a header per value ("$group" in a groupTemplate action's set). Sort by a VALUE for "due first": {"by":{"calc":"days_left","to":"$row.due"},"dir":"asc"}.
- {"type":"card","title"?,"subtitle"?,"value"?,"badge"?,"layout"?:"column"|"row","children":[up to 6 of collection, card, line, toggle, stepper, action, timer, progress]}  for anything with parts. {"type":"line","title"?,"subtitle"?,"value"?,"children":[up to 3 toggle, stepper, action or timer]}  one compact row; for controls per kind, a card holding one line per kind, each with its own when. Templates nest 3 deep.
- {"type":"toggle","col"} flips a boolean of the enclosing row; {"type":"stepper","col","step"?,"min"?,"max"?,"label"?} is -/+ on a number.
- {"type":"action","label","op":"insert"|"start"|"finish"|"stamp"|"update"|"delete","target":slot|"row","set"?:{col:value},"cols"?:[datetimeCols],"copy"?:{"from":slot,"to":slot,"set":{col:"$src.col"}},"style"?,"confirm"?,"when"?}  insert adds a row to slot target; start adds a flow row (copy copies the enclosing row's children into the new flow's child slot: a workout from a routine); finish ends the enclosing row or a flow slot; stamp writes now into cols; update sets columns of the enclosing row (mark paid, watered now); delete of "row" deletes it and its children.
- tokens: text, title, subtitle, value and badge take "$row.col", also inside words ("$row.reps reps"). In set a ref column takes "$parent" (the enclosing row), "$open" (that slot's open flow row) or "$row"; other columns a literal, "$now", "$row.col" or "$last.col" (the newest row's value under the same parent, else anywhere). Set both refs of a two-ref row.
- "when":{"col","op":"empty"|"notEmpty"} or {"col","op":"eq","value"} on any node or form field hides it while false (Done while done_at is empty).`;

const valuesOf = (tier) => `VALUE (a figure in a component${allowedIn(tier, 'number') ? ', number, ring' : ''} or row value): a number, a "$row.col" token, a calc, or a table aggregate {"agg":"count|sum|avg|min|max|latest","of":slot,"col"?,"where"?,"range"?}; {"calc":"trend","agg","of","col"?,"period":"week|month"} (the change against the last period, for a figure's trend); {"calc":"ratio","a":VALUE,"b":VALUE}; {"calc":"left","limit":VALUE,"used":VALUE}; {"calc":"next_due","from":dateCol,"every":numberCol} (a date); {"calc":"days_left","to":VALUE} (negative: overdue); {"calc":"days_since","from":VALUE} (a date: drawn "N days ago", "today"; for "applied 12 days ago" on a row); {"calc":"projection","of","x","y","goal","by"} (where the trend lands by a date)`;

// One line per prebuilt component (every tier has them all).
const COMPONENT_DOCS = [
  '{"type":"stat_tiles","items":[2-6 {"label","value":VALUE,"unit"?,"trend"?,"format"?,"better"?}]} a row of big figures (better "down": a fall is good, for spending or weight)',
  '"hero":{"type":"hero_number","value","label"?,"unit"?,"trend"?,"format"?,"better"?} a screen\'s hero (header "hero")',
  '{"type":"quick_add","slot","fields":[1-3 columns],"submit"?,"scope"?} a short add form; a date it leaves out is filled with today',
  '{"type":"habit_grid","slot","habit":choiceCol,"col":dateCol,"weeks"?} the week as one-tap ticks per habit (the options), then a streak and the past weeks as squares per habit',
  '{"type":"ring_set","slot":categories,"name"?,"limit":numberCol,"of":spends with a ref to slot,"col","date"?,"period"?:"month|week","rowOpen"?:screenId} a ring per category against its own limit, with what is left',
  '{"type":"week_planner","slot","day":dateOrWeekdayCol,"slotCol":choiceCol,"show"?:col} days across, options down (meals, periods, people); tap a cell to fill it',
  '{"type":"month_calendar","slot","col","show"?,"mark"?:"dot|count|heat"} a month with a mark per day that has rows; tap a day to see and add its rows',
  '{"type":"kanban","slot","col":choiceCol,"title":col,"subtitle"?:col,"empty"?} a column per stage; cards move between them',
  '{"type":"goal_chart","slot","x":dateCol,"y":numberCol,"goal":VALUE,"by":"YYYY-MM-DD","unit"?,"title"?} now, where the trend lands, the goal line and a projection',
  '{"type":"detail_header","slot","title":col,"subtitle"?,"badges"?:[cols]} the top of a screen opened for a row',
  '{"type":"timeline","slot","col":dateCol,"title":col,"subtitle"?,"limit"?,"rowOpen"?} newest first beside their dates',
  '{"type":"top_bars","slot","group":col,"agg","col"?,"title","range"?} biggest groups first',
];
const componentsOf = (tier) => {
  const base = allowedIn(tier, 'stack');
  return `Components, shortcuts for ready-made pieces (in a screen's blocks${base ? ' or containers' : ''} or as its hero, not in templates). They also take "when" and "open" (a screenId, or {"app":slot} on a read slot: opens the app that fills that table):\n${COMPONENT_DOCS.map((d) => `- ${d}`).join('\n')}`;
};

// The base pieces, one doc per type; a tier's prompt lists the ones it may use (js/spec.js SIMPLE_PIECES, ADVANCED_PIECES).
export const PIECE_DOCS = {
  stack: '{"type":"stack","children":[1-12]}',
  row: '{"type":"row","justify"?:"start|center|end|between","wrap"?,"children":[1-4]}',
  grid: '{"type":"grid","columns":2-4,"aspect"?:"square|wide|tall|auto","children":[2-12]}',
  section: '{"type":"section","title","subtitle"?,"action"?:button|action,"collapsible"?:true,"children":[...]}',
  scroller: '{"type":"scroller","children":[...]} (one sideways row)',
  pager: '{"type":"pager","pages":[2-6 {"label","children":[...]}]} (swipeable cards with dots)',
  text: '{"type":"text","text","role"?:"display|title|body|caption"}',
  number: '{"type":"number","value":VALUE,"label"?,"unit"?,"format"?:"number|currency|percent|whole|duration","size"?:"md|lg|xl","trend"?:VALUE,"better"?:"up|down"}',
  badge: '{"type":"badge","text"|"value"}',
  icon: '{"type":"icon","emoji","size"?:"sm|md|lg"}',
  ring: '{"type":"ring","value":VALUE,"goal":VALUE,"label"?,"unit"?,"size"?}',
  divider: '{"type":"divider"}',
  spacer: '{"type":"spacer","size"?:"sm|md|lg"}',
  sparkline: '{"type":"sparkline","of":slot,"x":dateCol,"y"?:numberCol,"agg"?,"bucket"?:"day|week|month","range"?,"where"?,"scope"?}',
  heatmap: '{"type":"heatmap","of":slot,"col":dateCol,"weeks"?:4-26,"value"?:{"agg","col"},"where"?,"scope"?} (a square per day; scope "parent" inside a template)',
  backlinks: '{"type":"backlinks","of":slot,"ref":refCol,"template"?,"limit"?,"empty"?} (inside a template: the rows of "of" that point at the enclosing row, "mentioned in")',
  insight: '{"type":"insight","title"?,"a":{"of","date","col"?,"agg"?,"label"?},"b":{...},"lag"?:0|1,"bucket"?:"day|week"} (says in words how two figures move together over time; lag 1: b the day after a)',
  matrix: '{"type":"matrix","slot","x":{"col","by":"options|weekday|hour","from"?,"to"?},"y":{...},"cell":node,"add"?:true|"toggle","today"?:true,"nav"?:true} rows by columns from data (weekday: a date or weekday column; hour: a time column, up to 12 hours; options: a choice column); add true opens a form with the cell filled in, "toggle" ticks in one tap; nav moves a dated grid by week',
  board: '{"type":"board","slot","col":choiceCol,"template":node,"move"?:true} a column per option, cards move between them',
  calendar: '{"type":"calendar","slot","col":dateCol,"view":"month|week","mark"?:"dot|count|heat","template"?,"add"?:true}',
};
const CONTAINER_ORDER = ['stack', 'row', 'grid', 'section', 'scroller', 'pager'];
const ELEMENT_ORDER = ['text', 'number', 'badge', 'icon', 'ring', 'divider', 'spacer', 'sparkline', 'heatmap', 'backlinks', 'insight'];
const DATA_ORDER = ['matrix', 'board', 'calendar'];
const docsOf = (tier, types) => types.filter((t) => allowedIn(tier, t)).map((t) => PIECE_DOCS[t]).join('; ');
const baseOf = (tier) => {
  if (!allowedIn(tier, 'stack')) return '';
  const data = docsOf(tier, DATA_ORDER);
  return `Base pieces (compose these with the blocks when no component fits: containers hold any node, also inside templates; 100 nodes per screen):
- shared: gap and pad "none|xs|sm|md|lg|xl", surface "plain|card|sunk|accent", tone "default|muted|accent|good|warn|bad", align "start|center|end|stretch", width (in a row: "fit" or 1-4), span (in a grid: 1-4), when, open, empty (text when it has nothing)
- containers (nest 4 deep, a template counts as a level): ${docsOf(tier, CONTAINER_ORDER)}
- elements: ${docsOf(tier, ELEMENT_ORDER)}${data ? `\n- data-shaped containers (on a screen, not in a template): ${data}` : ''}`;
};

// "Give home the structure the data has": each line only where the tier has its pieces.
const STRUCTURES = [
  { text: 'the one number that matters: a hero' },
  { text: 'a few figures: stat_tiles' },
  { text: 'rows on days or options (meals, periods, people): week_planner' },
  { text: 'a timetable (weekday by hour): a matrix', uses: ['matrix'] },
  { text: 'dated things ahead: month_calendar' },
  { text: 'a status that moves: kanban' },
  { text: 'figures against limits: ring_set' },
  { text: 'one figure against a goal: a ring', uses: ['ring'] },
  { text: 'ticks per day: habit_grid' },
  { text: 'a goal by a date: goal_chart' },
  { text: 'what is due or overdue: a collection of lines sorted by days_left' },
  { text: 'looking back at a glance: a sparkline or heatmap before any list', uses: ['sparkline', 'heatmap'] },
  { text: 'biggest groups: top_bars' },
  { text: 'several tables: a grid of tiles that open their apps', uses: ['grid'] },
  { text: 'or a pager of cards', uses: ['pager'] },
  { text: 'does one thing go with another: an insight', uses: ['insight'] },
];
const designOf = (tier) => {
  const base = allowedIn(tier, 'stack');
  const grids = allowedIn(tier, 'matrix') ? 'week_planner, habit_grid, a matrix' : 'week_planner, habit_grid';
  return `Design (the look is yours; answer the request, not a template; the examples in a request are illustrations of the range, never copy one):
- Start from what the person does every day and what their data looks like. Name the shape in the brief ("Shape: planner"; at most two): calculator (answers from typed numbers, their numbers as defaults), checklist, collection (things kept and browsed), planner (things on days or times ahead), queue, log (records over time), session (a live activity with parts), dashboard (an overview of tables the person already fills).
- Give home the structure the data has, not the usual one: ${gated(tier, STRUCTURES, '; ')}. Stats, a button and a list is the wrong default: a list is for finding and fixing.
- Group with ${base ? 'sections, ' : ''}tabs and screens; a sheet for a short add form; a screen opened for a row (detail_header) for things with parts; a list with edit:true where past entries are found and fixed.
- Grids (${grids}) only when rows really sit on days, times or options (a meal plan, a timetable, habit ticks), and never as the whole home: home also shows the figure or what is due.
- ${base ? (allowedIn(tier, 'matrix') ? 'Components are shortcuts: use one when it fits exactly, compose base pieces when it does not.' : 'Components first; when none fits, compose the base pieces.') : 'Build from the components and the blocks above; they already work well on a phone.'} The older blocks stay right where they fit (a form, a filtered history list, a calculator, session cards).${base && allowedIn(tier, 'matrix') ? '' : ' When editing an app, keep the pieces it already has, also ones not listed here.'}
- Design like an app developer: domain words and the user's numbers, not generic fields; about 5 blocks per screen; things with a duration get a flow; things with parts get child slots.
Sessions of items (workout of exercises, trip of stops): the active screen has a count-up timer, session stats, a collection of cards, one per item (child flow, added by a form), each with a calc badge or value (sets done, volume), its parts as compact lines (steppers, toggle), a "+ Set" insert copying $last, a rest countdown where rests matter, a Done finish hidden by when once finished and a link Remove, then one primary Finish button. Past sessions open a detail screen with the same cards. No flat list plus form where cards fit. When something can't be built, build the closest version, say plainly what is not possible yet, and list it in <gaps>. When editing, keep everything not asked to change, including slots, column keys, screen ids and components.`;
};

const REPLY_EXAMPLE = `Reply example for "workout tracker" (then the json block with the complete spec):
<brief>Shape: session + log (they train in live workouts and want progress). Records: workouts (flow), exercises (child flow), sets (weight, reps, done). Intents: start a workout, log sets in a tap, see progress. Home: this week's sets as the hero, Start, recent workouts; tabs to history and progress. Defaults: + Set copies the last set. Out of scope: routines.</brief>
Built Training Log: start a workout, add each exercise as a card, tick off sets and tap + Set to repeat the last one, then finish. I assumed you train in sessions of several exercises and want weights and reps, not units; say if you would rather log single sets.
<next>
Add a notes field to each workout
Show my heaviest lift per exercise
</next>
<gaps>
Saved routines to start a workout from
</gaps>`;

export function builderSystem(tier) {
  const t = TIERS.includes(tier) ? tier : 'opus';
  return [HEAD, shapeOf(t), BLOCKS, valuesOf(t), componentsOf(t), baseOf(t), designOf(t), REPLY_EXAMPLE].filter(Boolean).join('\n\n');
}
// One fixed prompt per tier; SYSTEM is the full (Opus) one, also used when the model has no tier.
export const SYSTEMS = Object.freeze(Object.fromEntries(TIERS.map((t) => [t, builderSystem(t)])));
export const SYSTEM = SYSTEMS.opus;
export const systemFor = (tier) => SYSTEMS[tier] || SYSTEM;

// Prompt size budget (Toolkit v2 PR D, docs/toolkit-v2-implementation.md "PR D"): before PR D the builder SYSTEM was
// 21,492 characters and the largest new-build prompt (SYSTEM plus checklist and recipes, schema not counted) 25,220.
// Neither may grow by more than 25%: SYSTEM is also what every edit (Haiku on the free path) reads, and the new-build
// context adds worked examples only while it stays under `build`. tests/unit/prompt.test.mjs enforces both.
// At most this many repair requests follow a build (0.18.0: 2; the second only for hard errors).
export const MAX_REPAIRS = 2;
export const PROMPT_BUDGET = { system: Math.floor(21492 * 1.25), build: Math.floor(25220 * 1.25) };

// What a NEW interface request carries after the schema: the checklist, the domain notes and 2 worked examples picked
// for the request and the building model's tier (js/examples.js: only examples made of that tier's pieces), each
// different in structure, within PROMPT_BUDGET.build together with that tier's system prompt.
export function buildContext(userText, tier = null) {
  const system = systemFor(tier);
  const intro = '\n\nWorked examples (illustrations: other apps, each meeting all 12 requirements in its own look; build what fits this request instead of copying one):';
  const headOf = (recipes) => `No interface exists yet; the user wants a new one. Write the <brief> first.\n\n${GENERAL_CHECKLIST}\n\n${formatRecipes(recipes, tier)}`;
  const picks = pickExamples(userText, Infinity, tier);
  // Examples are the strongest signal: when the best one would not fit beside two domain notes, keep only the first note.
  let recipes = pickRecipes(userText);
  const fits = (text) => system.length + text.length <= PROMPT_BUDGET.build;
  if (picks.length && recipes.length > 1 && !fits(`${headOf(recipes)}${intro}\n\n${formatExample(picks[0])}`)) recipes = recipes.slice(0, 1);
  let out = headOf(recipes);
  const shown = [];
  // The 2 most relevant examples that fit: when a picked one is too long for the budget, the next best one takes its place.
  for (const e of picks) {
    if (shown.length >= 2) break;
    const next = `${shown.length ? '' : intro}\n\n${formatExample(e)}`;
    if (!fits(out + next)) continue;
    out += next;
    shown.push(e.id);
  }
  return out;
}

// 0.18.0: today's date and weekday ("Today is Fri 11 Dec 2026") go in the request message, never in SYSTEM, so the cached
// system prompt and its hash stay as they are. Without it the builder guessed dates ("by June" came out in the past).
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function todayLine(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `Today is ${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} (${iso}). Use it for any date: deadlines and goal dates ("by June") must be in the future.`;
}

// The brief is the model's private planning section; the user never sees it.
function splitBrief(text) {
  const m = /<brief>([\s\S]*?)<\/brief>/i.exec(text);
  if (!m) return { text, brief: '' };
  return { text: text.replace(m[0], '').trim(), brief: m[1].trim() };
}

// <next> holds tappable follow-up requests. Tolerate it missing, unclosed or oddly bulleted.
function splitNext(text) {
  const m = /<next>([\s\S]*?)<\/next>/i.exec(text);
  let rest = m ? text.replace(m[0], '') : text;
  rest = rest.replace(/<\/?next>/gi, '').replace(/\n{3,}/g, '\n\n').trim();
  const lines = m ? m[1].split('\n').map((l) => l.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, '').replace(/^["\u201C]|["\u201D]$/g, '').trim()).filter(Boolean) : [];
  return { text: rest, next: [...new Set(lines.map((l) => l.slice(0, 90)))].slice(0, 4) };
}

// <gaps> lists what the user asked for that the vocabulary cannot do. Same tolerance as <next>.
function splitGaps(text) {
  const m = /<gaps>([\s\S]*?)<\/gaps>/i.exec(text);
  let rest = m ? text.replace(m[0], '') : text;
  // An unclosed tag: everything after it up to a code fence or the end is the list.
  let open = null;
  if (!m) {
    const u = /<gaps>([\s\S]*?)(?=```|$)/i.exec(rest);
    if (u) { open = u[1]; rest = rest.replace(u[0], ''); }
  }
  rest = rest.replace(/<\/?gaps>/gi, '').replace(/\n{3,}/g, '\n\n').trim();
  const body = m ? m[1] : open;
  const lines = body ? body.split('\n').map((l) => l.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, '').replace(/^["\u201C]|["\u201D]$/g, '').trim()).filter(Boolean) : [];
  return { text: rest, gaps: [...new Set(lines.map((l) => l.slice(0, 200)))].slice(0, 6) };
}

function extractSpec(raw) {
  const b = splitBrief(raw);
  const g = splitGaps(b.text);
  const n = splitNext(g.text);
  const out = extractFenced(n.text);
  if (b.brief) out.brief = b.brief;
  if (n.next.length) out.next = n.next;
  if (g.gaps.length) out.gaps = g.gaps;
  return out;
}

// Which step the model is on, from the text received so far.
export function stageOf(text) {
  const t = text.trimStart();
  if (!t || (t[0] === '<' && '<brief>'.startsWith(t.toLowerCase()))) return 'thinking';
  if (/<brief>/i.test(t) && !/<\/brief>/i.test(t)) return 'planning';
  if (t.includes('```')) return 'building';
  return 'writing';
}

function extractFenced(text) {
  const m = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  if (!m) return { reply: text.trim(), spec: null };
  let spec = null;
  let error = null;
  try { spec = JSON.parse(m[1]); } catch (e) { error = `The JSON did not parse: ${e.message}`; }
  return { reply: text.replace(m[0], '').trim(), spec, error };
}

const TIMEOUT_MS = 120000;

// Why the request never got an HTTP response, in words the user can act on.
function reachError(e, timedOut) {
  if (timedOut) return new Error('Couldn\'t reach Claude: no answer after 2 minutes. Check your connection and try again.');
  const msg = (e && e.message) || String(e);
  let hint = 'Check your connection, keep OneBase open while Claude works, and turn off any VPN or content blocker for this app, then try again.';
  if (/ISO-8859-1|header|invalid value/i.test(msg)) hint = 'Your API key contains characters that can\'t be sent. Remove it in the key settings and paste it again.';
  return new Error(`Couldn't reach Claude: ${msg}. ${hint}`);
}

const stopped = () => Object.assign(new Error('Stopped'), { name: 'AbortError' });

// Reads the server-sent events of a streamed Messages response and returns the text.
// onText gets the text received so far; touch() is called per chunk (idle timeout).
async function readStream(res, { signal, touch, onText, onUsage }) {
  const reader = res.body.getReader();
  const cancel = () => { reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  const dec = new TextDecoder();
  const blocks = [];
  let stop = null;
  let usage = {};
  let buf = '';
  const handle = (block) => {
    let event = '';
    const data = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (!data.length) return;
    let d;
    try { d = JSON.parse(data.join('\n')); } catch { return; }
    const type = d.type || event;
    if (type === 'error') {
      const e = d.error || {};
      throw Object.assign(new Error(`Claude returned an error${e.type ? ` (${e.type})` : ''}. ${e.message || ''}`.trim()), { final: true });
    }
    if (type === 'message_start' && d.message && d.message.usage) usage = { ...usage, ...d.message.usage };
    if (type === 'message_delta' && d.usage) usage = { ...usage, ...d.usage };
    if (type === 'content_block_start' && d.content_block && d.content_block.type === 'text') {
      blocks[d.index] = d.content_block.text || '';
    } else if (type === 'content_block_delta' && d.delta && d.delta.type === 'text_delta') {
      blocks[d.index] = (blocks[d.index] || '') + (d.delta.text || '');
      if (onText) onText(blocks.filter((x) => x !== undefined).join('\n'));
    } else if (type === 'message_delta' && d.delta && d.delta.stop_reason) {
      stop = d.delta.stop_reason;
    }
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      touch();
      buf += dec.decode(value, { stream: true });
      let m;
      while ((m = /\r?\n\r?\n/.exec(buf))) {
        handle(buf.slice(0, m.index));
        buf = buf.slice(m.index + m[0].length);
      }
    }
    buf += dec.decode();
    if (buf.trim()) handle(buf);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
  if (onUsage && (usage.input_tokens || usage.output_tokens)) onUsage(usage);
  if (signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  if (stop === 'refusal') throw Object.assign(new Error('The model declined that request.'), { final: true });
  return blocks.filter((x) => x !== undefined).join('\n');
}

// onText(textSoFar) is called as the reply streams in. Falls back to reading a plain JSON
// reply when the response is not an event stream (old browsers, proxies).
async function post(key, messages, effort = 'low', signal = null, onText = null, kind = 'new', model = null) {
  const server = !key && serverAvailable();
  if (!server && !/^[\x21-\x7E]+$/.test(key)) throw new Error('Your API key contains characters that can\'t be sent. Remove it in the key settings and paste it again.');
  if (signal && signal.aborted) throw stopped();
  const ctl = new AbortController();
  let timedOut = false;
  let byUser = false;
  const onAbort = () => { byUser = true; ctl.abort(); };
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  let timer;
  // The model that runs, and its tier's fixed system prompt (0.18.0 stage 3: each tier reads only its own pieces).
  const used = model || (server ? freeModelFor(kind) : getModel());
  const system = systemFor(tierOfModel(used));
  // My Base counts each reply on this phone (js/ai-usage.js): free or own key, at the model that ran.
  const onUsage = (usage) => recordAiUsage({ path: server ? 'free' : 'own', model: used, usage });
  // No bytes for two minutes counts as no answer; every streamed chunk restarts the clock.
  const touch = () => { clearTimeout(timer); timer = setTimeout(() => { timedOut = true; ctl.abort(); }, TIMEOUT_MS); };
  touch();
  let res;
  let body;
  let streamed = null;
  try {
    res = await fetch(server ? aiEndpoint() : 'https://api.anthropic.com/v1/messages', server ? {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind, system, messages, effort, device: deviceId(), model: used }),
    } : {
      method: 'POST',
      signal: ctl.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: used,
        max_tokens: 16000,
        stream: true,
        output_config: { effort },
        fallbacks: 'default',
        system,
        messages,
      }),
    });
    if (server) noteFreeReply(res); // this device's share of the free month (My Base)
    const type = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
    if (res.ok && /text\/event-stream/i.test(type) && res.body && typeof res.body.getReader === 'function') {
      streamed = await readStream(res, { signal: ctl.signal, touch, onText, onUsage });
    } else {
      body = await res.text();
    }
  } catch (e) {
    if (byUser) throw stopped();
    if (timedOut) throw reachError(e, true);
    // A failure reported inside the stream is already worded for the user.
    if (e && e.final) throw e;
    if (e && e.name === 'AbortError') throw e;
    throw reachError(e, false);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
  if (streamed !== null) return streamed;
  let data = null;
  try { data = JSON.parse(body); } catch { /* not JSON */ }
  if (!res.ok) {
    const detail = (data && data.error && data.error.message) || '';
    if (server) {
      const code = data && data.error && data.error.code;
      if (code === 'device_cap') markFreeCapped();
      if (SERVER_ERRORS[code]) throw new Error(SERVER_ERRORS[code]);
      if (res.status === 429) throw new Error(SERVER_ERRORS.rate_limited);
      throw new Error(`The free AI service had a problem (${res.status}). Try again in a moment, or add your own key in the key settings.`);
    }
    if (res.status === 401) throw new Error(`Claude rejected the API key (401${detail ? `: ${detail}` : ''}). Check it in the key settings.`);
    if (res.status === 429) throw new Error('Rate limited. Wait a moment and try again.');
    throw new Error(`Claude returned an error (${res.status}). ${detail}`.trim());
  }
  if (!data) throw new Error('Claude sent a reply OneBase couldn\'t read. Try again.');
  if (data.usage) onUsage(data.usage);
  if (data.stop_reason === 'refusal') throw new Error('The model declined that request.');
  return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
}

// chat: [{role:'user'|'agent', text}]. Returns {reply, spec|null, gaps: string[], brief?, suggestions?}.
// onProgress(stage): thinking, planning, writing, building, checking, fixing, rechecking (Sonnet redoing a free edit).
// A result with a spec also carries `model` ("Haiku"...) and, when Sonnet redid a free edit, `redone: true`.
// New interfaces get a thinking step (the brief), domain recipes and effort 'medium'.
export async function askModel({ chat, schema, currentSpec, signal, onProgress, now }) {
  const key = getKey();
  const isNew = !currentSpec;
  const userText = chat.filter((m) => m.role === 'user').map((m) => m.text).join('\n');
  const context = `${todayLine(now)}\n\nThe user's database schema (names and kinds only; you cannot see rows):\n${JSON.stringify(schema)}\n\n` +
    (currentSpec
      ? `The interface being edited, current spec:\n${JSON.stringify(currentSpec)}`
      : buildContext(userText, tierOfModel(!key && serverAvailable() ? freeModelFor('new') : getModel())));
  const messages = [];
  for (const m of chat) {
    const role = m.role === 'user' ? 'user' : 'assistant';
    if (messages.length && messages[messages.length - 1].role === role) messages[messages.length - 1].content += `\n\n${m.text}`;
    else messages.push({ role, content: m.text });
  }
  while (messages.length && messages[0].role !== 'user') messages.shift();
  messages[messages.length - 1].content = `${context}\n\nUser message:\n${messages[messages.length - 1].content}`;
  const effort = isNew ? 'medium' : 'low';

  // The model's spec with "minVersion" filled in (js/lint.js addMinVersion), so a missing one never costs a repair.
  const parse = (raw) => { const o = extractSpec(raw); if (o.spec) o.spec = addMinVersion(o.spec); return o; };
  // 0.18.0: pieces outside the building model's tier are a validation error; an edit may keep the pieces the app had.
  const keep = currentSpec ? [...pieceTypes(currentSpec).keys()] : [];
  // Requirement errors (js/lint.js lintRequirements) go back like lint problems. An edit is only held to the ones it adds.
  const reqBefore = new Set(currentSpec ? requirementErrors(currentSpec) : []);
  const check = (o, model) => {
    const hard = o.error ? [o.error] : o.spec ? validateSpec(o.spec, { tier: tierOfModel(modelOf(model)), keep }) : [];
    // Edits keep the app's shape, so the shape rules only run on new interfaces, with the shape the brief names, and the
    // structure rules for a fresh build (build: true) only there too.
    const shapes = isNew ? shapesOf(o.brief) : [];
    const soft = !hard.length && o.spec ? [...lintSpec(o.spec, { shapes, build: isNew, tier: tierOfModel(modelOf(model)) }), ...requirementErrors(o.spec).filter((m) => !reqBefore.has(m))] : [];
    return { hard, soft };
  };
  const done = (o) => {
    const res = { reply: o.reply || (o.spec ? `Here is ${o.spec.name}.` : ''), spec: o.spec };
    if (o.brief) res.brief = o.brief;
    if (o.next) res.suggestions = o.next;
    res.gaps = o.gaps || [];
    return res;
  };

  let stage = '';
  let locked = false; // while Sonnet re-does an edit, the streamed text must not replace "Double-checking this change…"
  const progress = (st) => { if (st !== stage) { stage = st; if (onProgress) { try { onProgress(st); } catch { /* UI only */ } } } };
  const streamed = (t) => { if (!locked) progress(stageOf(t)); };
  const kind = isNew ? 'new' : 'edit';
  const free = !key && serverAvailable();
  const lastUser = [...chat].reverse().find((m) => m.role === 'user');
  const request = lastUser ? lastUser.text : '';
  // Which model ends up making the change, for the "Made with ..." note and the tier: a pinned model on the free path, else the picker's.
  const modelOf = (model) => model || (free ? freeModelFor(kind) : getModel());
  const labelOf = (model) => modelLabel(modelOf(model));
  progress('thinking');

  // The normal flow: ask, validate and lint, then repair passes that show the model what the validator found. A first
  // repair fixes hard errors or quality problems; a second one (MAX_REPAIRS) runs for hard errors only, so a build the
  // validator still rejects gets another go (0.18.0) while a quality nag never costs more than one extra request.
  const run = async (model) => {
    const raw = await post(key, messages, effort, signal, streamed, kind, model);
    progress('checking');
    let out = parse(raw);
    let { hard, soft } = check(out, model);
    const first = out;
    const firstHard = hard;
    let pass = 0;
    // Hints (js/lint.js HINT) go along with a repair but never cause one.
    while (pass < MAX_REPAIRS && (hard.length || (pass === 0 && soft.some((m) => !isHint(m))))) {
      const note = [hard.length ? `That spec was rejected by the validator:\n- ${hard.join('\n- ')}` : '',
        soft.length ? `Quality problems to fix:\n- ${soft.join('\n- ')}` : ''].filter(Boolean).join('\n');
      const retry = [...messages,
        { role: 'assistant', content: hard.length ? '(previous attempt contained an invalid spec)' : '(previous attempt had quality problems)' },
        { role: 'user', content: `${note}\nSend a corrected reply with the complete spec.` }];
      progress('fixing');
      pass += 1;
      const prev = out;
      out = parse(await post(key, retry, effort, signal, null, kind, model));
      progress('checking');
      ({ hard, soft } = check(out, model));
      if (!out.brief && prev.brief) out.brief = prev.brief;
      if (!out.next && prev.next) out.next = prev.next;
      if (!out.gaps && prev.gaps) out.gaps = prev.gaps;
    }
    if (hard.length) {
      // A spec that only had soft problems is still better than a failed repair.
      if (!firstHard.length && first.spec) return done(first);
      return { reply: `I couldn't produce a valid interface for that (${hard[0]}). Try rephrasing.`, spec: null, gaps: out.gaps || first.gaps || [], errors: hard, failedSpec: out.spec || null };
    }
    return done(out);
  };
  // Only edits carry the model: it is shown under "What changed".
  const named = (res, model, redone = false) => (res.spec && !isNew ? { ...res, model: labelOf(model), ...(redone ? { redone: true } : {}) } : res);

  if (free && !isNew && FREE_MODELS.edit !== FREE_FALLBACK) {
    // Free edits (only when FREE_MODELS.edit is not Sonnet) start on the cheaper model with no repair loop of its own: one look at the answer (js/edit-guard.js), and if it is
    // invalid, adds lint problems or loses something that was not asked for, the same messages go once to Sonnet.
    const model = FREE_MODELS.edit;
    const out = parse(await post(key, messages, effort, signal, streamed, kind, model));
    progress('checking');
    if (!needsFallback(out, currentSpec, request, { tier: tierOfModel(model), keep }).length) return named(done(out), model);
    locked = true;
    progress('rechecking');
    return named(await run(FREE_FALLBACK), FREE_FALLBACK, true);
  }
  return named(await run(null), null);
}

// ---------- scripted sessions (no key, or offline) ----------

const clone = (o) => JSON.parse(JSON.stringify(o));

export const SCRIPTED_NEW = [
  {
    prompt: 'Which bowling alley do I score best at?',
    match: /alley|location|where|bowl|leaderboard/i,
    reply: 'Built Alley Leaderboard. It compares your average score at each location, shows your best game, and lists your top games. It only needs read access to a table with a date, a score and a location.',
    spec: {
      name: 'Alley Leaderboard', icon: '🏆', color: '#b7791f', description: 'Compares your scores by location.', look: { hue: 25, mood: 'bold', surface: 'cards', shape: 'sharp', density: 'compact' },
      needs: [{ slot: 'games', label: 'Games to compare', access: 'read', columns: [
        { key: 'date', kind: 'date', label: 'Date' }, { key: 'score', kind: 'number', label: 'Score' }, { key: 'location', kind: 'text', label: 'Location' }] }],
      blocks: [
        { type: 'chart', slot: 'games', title: 'Average score by location', kind: 'bar', x: 'location', y: 'score', groupBy: 'value', agg: 'avg' },
        { type: 'stats', slot: 'games', items: [{ label: 'Best game', agg: 'max', col: 'score' }, { label: 'Games', agg: 'count' }] },
        { type: 'list', slot: 'games', title: 'Top games', rule: true, cols: { title: 'location', subtitle: 'date', value: 'score' }, sort: { col: 'score', dir: 'desc' }, filter: null, limit: 5 },
      ],
    },
  },
  {
    prompt: 'Where is my money going each month?',
    match: /money|spend|expense|budget|month/i,
    reply: 'Built Spending Summary. It totals your expenses, breaks them down by category and by month, and lists the largest ones. Read access only.',
    spec: {
      name: 'Spending Summary', icon: '💸', color: '#0b7285', description: 'Totals by category and by month.', look: { hue: 175, mood: 'dark', surface: 'cards', shape: 'soft', density: 'compact' },
      needs: [{ slot: 'expenses', label: 'Expenses to summarise', access: 'read', columns: [
        { key: 'date', kind: 'date', label: 'Date' }, { key: 'amount', kind: 'number', label: 'Amount', format: 'currency' }, { key: 'category', kind: 'text', label: 'Category' }] }],
      blocks: [
        { type: 'stats', slot: 'expenses', items: [{ label: 'Total', agg: 'sum', col: 'amount' }, { label: 'Largest', agg: 'max', col: 'amount' }] },
        { type: 'chart', slot: 'expenses', title: 'By category', kind: 'bar', x: 'category', y: 'amount', groupBy: 'value', agg: 'sum' },
        { type: 'chart', slot: 'expenses', title: 'By month', kind: 'bar', x: 'date', y: 'amount', groupBy: 'month', agg: 'sum' },
        { type: 'list', slot: 'expenses', title: 'Largest expenses', rule: true, cols: { title: 'category', subtitle: 'date', value: 'amount' }, sort: { col: 'amount', dir: 'desc' }, filter: null, limit: 5 },
      ],
    },
  },
  {
    prompt: 'Track my car mileage for work trips',
    match: /mile|car|trip|drive/i,
    reply: "Built Mileage Tracker. The home screen totals your miles and trips and shows the latest three, an Add a trip button opens a form for the date, miles and purpose, and All trips lists every one (tap a trip to fix it). You don't have a trips table yet, so the next step will offer to create one.",
    spec: {
      name: 'Mileage Tracker', icon: '🚗', color: '#6741d9', description: 'Log trips and total the distance.', look: { hue: 240, mood: 'calm', surface: 'sheet', shape: 'soft', density: 'compact' },
      needs: [{ slot: 'trips', label: 'Trips', access: 'write', columns: [
        { key: 'date', kind: 'date', label: 'Date' }, { key: 'miles', kind: 'number', label: 'Miles' }, { key: 'purpose', kind: 'text', label: 'Purpose' }] }],
      screens: [
        { id: 'home', title: 'Mileage', blocks: [
          { type: 'stats', slot: 'trips', items: [{ label: 'Total miles', agg: 'sum', col: 'miles' }, { label: 'Trips', agg: 'count' }] },
          { type: 'button', label: 'Add a trip', to: 'add', style: 'primary' },
          { type: 'button', label: 'All trips', to: 'trips', style: 'link' },
          { type: 'list', slot: 'trips', title: 'Recent trips', cols: { title: 'purpose', subtitle: 'date', value: 'miles' }, sort: { col: 'date', dir: 'desc' }, limit: 3 },
        ] },
        { id: 'add', title: 'Add a trip', blocks: [
          { type: 'form', slot: 'trips', title: 'Add a trip', submit: 'Save trip', then: 'back', fields: [
            { col: 'date', label: 'Date' }, { col: 'miles', label: 'Miles', min: 0, placeholder: '0' }, { col: 'purpose', label: 'Purpose', placeholder: 'Client visit', suggest: true }] },
        ] },
        { id: 'trips', title: 'All trips', blocks: [
          { type: 'list', slot: 'trips', cols: { title: 'purpose', subtitle: 'date', value: 'miles' }, sort: { col: 'date', dir: 'desc' }, limit: 50, edit: true },
        ] },
      ],
    },
  },
  {
    prompt: 'Build me a workout tracker',
    match: /workout|gym|lift|training|exercise/i,
    reply: 'Built Training Log. I assumed you train in sessions of several exercises: Start workout opens a live workout screen where each exercise is a card. Tap + Set to repeat your last set, nudge weight and reps with the steppers, tick sets done, and mark the exercise Done. Finish workout saves the session. You also get history, a page for each workout and progress charts. Say if you would rather log single sets. It needs access to three tables, workouts, exercises and sets, and can delete them (with undo).',
    spec: trainingLog,
  },
];

export function scriptedNew(text) {
  const hit = SCRIPTED_NEW.find((s) => s.prompt === text) || SCRIPTED_NEW.find((s) => s.match.test(text));
  if (!hit) {
    return { reply: 'No API key is set, so I can only run the three example sessions below. Add a key (the key icon on Home) to describe anything you like.', spec: null };
  }
  return { reply: hit.reply, spec: clone(hit.spec) };
}

const describeBlock = (b) => {
  if (b.type === 'form') return `a form that adds a row to "${b.slot}"`;
  if (b.type === 'stats') return `${b.items.length} summary number${b.items.length > 1 ? 's' : ''} (${b.items.map((i) => i.label).join(', ')})`;
  if (b.type === 'chart') return `a ${b.kind} chart${b.title ? ` ("${b.title}")` : ''}`;
  if (b.type === 'list') return `a list${b.title ? ` ("${b.title}")` : ''}${b.rule ? ' with a ranking rule you can edit' : ''}${b.edit ? ' whose rows you can edit' : ''}`;
  if (b.type === 'filter') return `a ${b.periods ? 'period' : 'category'} filter for "${b.slot}"`;
  if (b.type === 'search') return `a search box for "${b.slot}"`;
  if (b.type === 'button') return `a "${b.label}" ${b.style === 'link' ? 'link' : 'button'}`;
  if (b.type === 'collection') return `a card for each row of "${b.slot}"${b.title ? ` ("${b.title}")` : ''}`;
  if (b.type === 'card') return `a card${b.title && !String(b.title).startsWith('$') ? ` ("${b.title}")` : ''}`;
  if (b.type === 'action') return `a "${b.label}" action`;
  return 'a note';
};

function explain(spec) {
  const screens = screensOf(spec);
  const needs = spec.needs.map((n) => `${n.access === 'delete' ? 'read, write and delete' : n.access === 'write' ? 'read and write' : 'read-only'} access to "${n.slot}" (${n.columns.map((c) => c.key).join(', ')})`);
  const tabs = Array.isArray(spec.tabs) && spec.tabs.length ? ` A tab bar at the bottom switches between ${spec.tabs.map((t) => t.label).join(', ')}.` : '';
  const tail = `${tabs ? tabs.trimEnd() + ' ' : ''}It asks for ${needs.join(' and ')}. It is a spec the app renders, not code, and deleting it leaves your data untouched.`;
  if (Array.isArray(spec.screens)) {
    const per = screens.map((s) => `${s.title} (${s.blocks.map(describeBlock).join(', ')})`);
    return `${spec.name} has ${screens.length} screen${screens.length > 1 ? 's' : ''}: ${per.join(', ')}. ${tail}`;
  }
  return `${spec.name} is ${screens[0].blocks.map(describeBlock).join(', ')}. ${tail}`;
}

const firstOf = (spec, type) => allBlocks(spec).map((x) => x.block).find((b) => b.type === type);
const numCol = (spec, slot) => spec.needs.find((n) => n.slot === slot)?.columns.find((c) => c.kind === 'number');
const dateCol = (spec, slot) => spec.needs.find((n) => n.slot === slot)?.columns.find((c) => c.kind === 'date');
const textCol = (spec, slot) => spec.needs.find((n) => n.slot === slot)?.columns.find((c) => c.kind === 'text');

// Each scripted edit: when it applies, the chip text, how free text matches it, and what it does.
const EDITS = [
  {
    chip: () => 'What does this interface do?',
    applies: () => true,
    match: /what|explain|how does|describe/i,
    run: (spec) => ({ reply: explain(spec) }),
  },
  {
    chip: (spec) => `Make the chart a ${firstOf(spec, 'chart').kind === 'line' ? 'bar' : 'line'} chart`,
    applies: (spec) => { const c = firstOf(spec, 'chart'); return c && (!c.groupBy || c.groupBy === 'month'); },
    match: /\b(bar|line)\b/i,
    run: (spec) => {
      const c = firstOf(spec, 'chart');
      c.kind = c.kind === 'line' ? 'bar' : 'line';
      return { reply: `Done. "${c.title || 'The chart'}" is now a ${c.kind} chart. Flip back to see it.`, spec, note: `Chart changed to ${c.kind}` };
    },
  },
  {
    chip: (spec) => { const c = numCol(spec, firstOf(spec, 'stats').slot); return `Add my lowest ${(c.label || c.key).toLowerCase()} to the summary`; },
    applies: (spec) => { const s = firstOf(spec, 'stats'); return s && s.items.length < 4 && numCol(spec, s.slot) && !s.items.some((i) => i.agg === 'min'); },
    match: /lowest|worst|minimum|\bmin\b/i,
    run: (spec) => {
      const s = firstOf(spec, 'stats');
      const c = numCol(spec, s.slot);
      s.items.push({ label: `Lowest ${(c.label || c.key).toLowerCase()}`, agg: 'min', col: c.key });
      return { reply: `Added "Lowest ${(c.label || c.key).toLowerCase()}" to the summary row. Flip back to see it.`, spec, note: 'Added lowest to summary' };
    },
  },
  {
    chip: () => 'Add a count of entries',
    applies: (spec) => { const s = firstOf(spec, 'stats'); return s && s.items.length < 4 && !s.items.some((i) => i.agg === 'count'); },
    match: /count|how many|number of/i,
    run: (spec) => {
      firstOf(spec, 'stats').items.push({ label: 'Entries', agg: 'count' });
      return { reply: 'Added an entry count to the summary row.', spec, note: 'Added entry count' };
    },
  },
  {
    chip: () => 'Show the 3 most recent instead',
    applies: (spec) => { const l = firstOf(spec, 'list'); return l && dateCol(spec, l.slot) && !(l.sort?.col === dateCol(spec, l.slot).key && l.limit === 3); },
    match: /recent|latest|newest/i,
    run: (spec) => {
      const l = firstOf(spec, 'list');
      l.sort = { col: dateCol(spec, l.slot).key, dir: 'desc' };
      l.limit = 3;
      l.title = 'Most recent';
      return { reply: 'The list now shows your 3 most recent entries, newest first.', spec, note: 'List: 3 most recent' };
    },
  },
  {
    chip: (spec) => `Add a chart by ${(textCol(spec, spec.needs[0].slot).label || textCol(spec, spec.needs[0].slot).key).toLowerCase()}`,
    applies: (spec) => { const n = spec.needs[0]; return textCol(spec, n.slot) && numCol(spec, n.slot) && !allBlocks(spec).some((x) => x.block.type === 'chart' && x.block.groupBy === 'value'); },
    match: /\bby (location|category|purpose|place)|breakdown|compare/i,
    run: (spec) => {
      const n = spec.needs[0];
      const t = textCol(spec, n.slot);
      const y = numCol(spec, n.slot);
      const agg = y.format === 'currency' ? 'sum' : 'avg';
      const title = `${agg === 'sum' ? 'Total' : 'Average'} ${(y.label || y.key).toLowerCase()} by ${(t.label || t.key).toLowerCase()}`;
      // The saved blocks (screensOf draws a copy for apps built from components, and a push there would be lost).
      (Array.isArray(spec.screens) ? spec.screens : screensOf(spec))[0].blocks.push({ type: 'chart', slot: n.slot, title, kind: 'bar', x: t.key, y: y.key, groupBy: 'value', agg });
      return { reply: `Added a bar chart: "${title}". It uses the same table, so no new access is needed.`, spec, note: `Added chart by ${t.key}` };
    },
  },
  {
    chip: () => 'Add a notes field',
    applies: (spec) => { const f = firstOf(spec, 'form'); const n = f && spec.needs.find((x) => x.slot === f.slot); return !!n && !n.columns.some((c) => c.key === 'notes') && JSON.stringify(spec).includes('"type":"form"'); }, // a form of its own, not one a component draws
    match: /\bnotes?\b|\bcomments?\b/i,
    run: (spec) => {
      const f = firstOf(spec, 'form');
      spec.needs.find((x) => x.slot === f.slot).columns.push({ key: 'notes', kind: 'text', label: 'Notes' });
      f.fields.push({ col: 'notes', label: 'Notes', placeholder: 'Anything to remember' });
      return { reply: 'Added a Notes field to the form. It needs one more text column in your table, so the next step will offer to add it. Existing rows are kept.', spec, note: 'Added notes field' };
    },
  },
];

// 0.18.1: an edit only counts when it really changes the spec. Apps built from components (quick_add, stat_tiles...) draw
// their blocks from a short form, so these edits, which push into the drawn blocks, would change nothing; they are not offered.
const changes = (e, spec) => { try { const r = e.run(clone(spec)); return !r.spec || JSON.stringify(r.spec) !== JSON.stringify(spec); } catch { return false; } };
const usableEdits = (spec) => EDITS.filter((e) => { try { return e.applies(spec) && changes(e, spec); } catch { return false; } });

export function scriptedSuggestions(spec) {
  return usableEdits(spec).map((e) => e.chip(spec)).slice(0, 4);
}

// Returns {reply, spec?, note?}. spec is a changed copy; the caller validates and versions it.
export function scriptedEdit(text, spec) {
  const usable = usableEdits(spec);
  const hit = usable.find((e) => e.chip(spec) === text) || usable.slice(1).find((e) => e.match.test(text)) || (EDITS[0].match.test(text) ? EDITS[0] : null);
  if (!hit) {
    return { reply: 'No API key is set, so I can only handle the example requests below. Add a key (the key icon on Home) for free-form changes.' };
  }
  return hit.run(clone(spec));
}

// SHA-256 (hex) of a tier's system prompt (no tier: the full Opus one, SYSTEM). The server only accepts prompts whose
// hash is in ops_config.allowed_prompt_hashes (see docs/ai-server.md), so every tier's hash must be listed there.
export async function promptHash(tier = null) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(systemFor(tier)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// { haiku, sonnet, opus }: the hash of each tier's builder prompt (kinds new and edit).
export async function promptHashes() {
  const out = {};
  for (const t of TIERS) out[t] = await promptHash(t);
  return out;
}
