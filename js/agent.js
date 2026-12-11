// The agent: turns a conversation into a spec. With an API key it calls Claude;
// without one it falls back to scripted sessions so the demo works offline.
// It is only ever given the table schema and the user's messages. Never rows.
import { validateSpec, screensOf, allBlocks, pieceTypes } from './spec.js';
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
// Free building (the owner's key, capped per device): new apps are built with Sonnet, edits to an existing app start on Haiku
// (about 20x cheaper per edit, same quality on the eval in tests/eval/edit-eval.mjs). When Haiku's edit fails the guard in
// js/edit-guard.js, the same edit is redone once on FREE_FALLBACK. Opus and the free choice need your own key.
export const FREE_MODELS = { new: 'claude-sonnet-5-5', edit: 'claude-haiku-5-5' };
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

export const SYSTEM = `You design small data interfaces for OneBase, a phone app where all of a user's data lives in one SQLite database on their device. An interface is a declarative JSON spec the app renders as a small app. You never write code, SQL or HTML, and never see rows: you get table and column names only.

A short request ("workout tracker") must come back better than typed: decide what a good app of that kind has and build it.

For a NEW interface reply in this order: (1) a <brief>...</brief> section, never shown to the user, about 120 words: "Shape: ..." and why (from the user's words); who it is for; records and how they relate; 3-5 intents; the structure of home and why it fits the data; the other screens; smart defaults; what is out of scope. (2) The user-facing reply: plain text, no markdown, 2-3 sentences: what you built, the key assumptions in plain words ("I assumed you train in sessions of several exercises"), then one short sentence inviting corrections. (3) exactly one \`\`\`json fenced block holding the COMPLETE spec. For edits write no brief: one or two short sentences, then the complete spec. If the user only asks a question, answer it and send no JSON.
After the reply and before the JSON (or at the end when there is no JSON) add <next>2 to 4 lines</next>: each a short, concrete follow-up request the user could tap, in the user's voice, specific to this app and what the pieces below can do. No numbering.
Also add <gaps>one short line per thing the user asked for that this vocabulary cannot do</gaps> (e.g. "a reminder a week after applying"); omit it when there is nothing. If something cannot be built, say in the reply what is stopping it and which piece or ability is missing.

Spec shape:
{
  "name": string, "icon": one emoji, "description": one short sentence, "minVersion"?: "0.17.0" (added for you when missing),
  "look": {"hue": 0-359, "mood", "surface", "shape", "density"},
  "needs": [ { "slot": identifier, "label": string, "access": "read" | "write" | "delete", "flow"?: {"start": datetimeCol, "end": datetimeCol, "screen": screenId | null},
               "columns": [ { "key": identifier, "kind": "date" | "datetime" | "number" | "text" | "boolean" | "choice" | "duration" | "ref" | "tags" | "longtext" | "time" | "weekday", "label": string, "format"?: "currency" | "stars", "to"?: slot, "options"?: [2-12 short strings, choice only], "whole"?: true, "default"?: literal } ] } ],
  "tabs"?: [ {"screen": screenId, "label": short text, "icon": one emoji}, ... ],
  "screens": [ { "id": identifier, "title": string, "header"?: "band" | "compact" | "hero" | "none", "hero"?: node, "present"?: "sheet", "blocks": [ node, ... ] }, ... ]
}
screens: 1 to 8, the first is home. Ids are unique, not "back"; each screen has a title and 1 to 8 blocks, and every non-home screen must be reachable via a tab, button "to", form "then", list "open", a node's "open" or a flow "screen". tabs: a bottom bar of 2 to 5 distinct screens, the first is home. header: band (the coloured band, default), compact (a plain title row), hero (with "hero": one number shown big in the band), none (a dashboard: start with a text of role display or title). present "sheet" opens a screen as a sheet over the one below (a short add form; not home, not a tab).
look: every NEW app gets one fitting its purpose. hue: sport 10-30, cooking 40-70, calm logs 130-160, money 160-190, sleep/focus 220-260, personal 280-330. mood: calm (everyday), bold (energetic: workouts, games), dark (night, money, focus). surface: sheet; cards for a dashboard home; flat for reading lists. shape: soft; sharp for sport and tools. density: compact for many rows, roomy for few. Home's one primary button sits in the coloured header. Edits keep it unless asked; "make it darker" changes only look.
A need is a table slot the user binds to one of their tables at install time; "needs": [] when nothing is stored (a pure calculator). Ask for "write" only if the interface has a form, flow or row controls; "delete" (write plus deleting rows) only if it has a delete action or an edit list, and then on every slot the delete touches, children included; never more access than used. When the user's schema has a suitable table, use its name as the slot and its column names as keys: an app may read tables other apps fill (access "read"). Never use "id" as a key or bake in personal values (goal targets, places).
Parent and child records: a "ref" column ("kind":"ref","to":"workouts") holds the id of a row in another slot; it is never a form field, scope fills it in. A "flow" makes a slot's rows start/finish records (a workout, a trip): the open one is the newest row whose end is empty, and it survives reloads. A child slot with a ref to a flow slot may have its own flow with "screen":null (an exercise in a workout); many children can be open at once. A row may hold two refs (a set has a workout and an exercise). Use datetime (not date) for timestamps; forms default it to now. Kinds: "choice" for a fixed set of categories (exercise type, mood, status) instead of free text; "duration" for lengths of time (stored as seconds, typed as minutes or m:ss); "whole":true on counts (reps, pages, pins) for the number keypad; "default" pre-fills steppers and $last; "tags" several labels per row (where op "has"); "longtext" notes and journal entries; "time" a clock time (HH:MM); "weekday" 1-7, Monday first (weekly repeats, entered once).

Blocks (every "slot" and column key must be declared in needs):
- {"type":"form","slot","title","submit","fields":[{"col","label","placeholder"?,"min"?,"max"?,"step"?,"options"?:[string],"suggest"?:true,"optional"?:true,"when"?,"control"?:"stepper"|"rating"|"slider"}],"then"?:screenId|"back","scope"?:"open"|"row"}  inserts a row (slot "write"); fields are required unless optional:true; then navigates after saving. A choice column shows as a segmented switch or chips. control on a number: "stepper" (-/+), "rating" (1-5 stars; the column may set "format":"stars"), "slider" (needs min and max; for 1-10 scales like effort or mood)
- {"type":"stats","slot","title"?,"items":[{"label","agg":"avg"|"max"|"min"|"sum"|"count","col"} or {"label","calc":"streak"|"days_since","of":slot,"col":date or datetime column}],"scope"?,"where"?,"range"?}  col is a number or duration column, omitted for count; at most 3 items; streak = days in a row with a row, days_since = days since the newest
- {"type":"chart","slot","title","kind":"line"|"bar","x":column,"y":number column,"groupBy"?:"value"|"month","agg"?:"avg"|"max"|"min"|"sum"|"count","goal"?:VALUE,"projection"?:true,"by"?:dateVALUE}  without groupBy x is a date or datetime column, one point per row; groupBy "value" groups a text x (biggest first), "month" groups a date or datetime x; grouped charts need agg (y may be omitted with count); also "where"?, "range"?. goal draws a goal line and projection a dashed trend to "by" with an "on track" sentence (ungrouped line only)
- {"type":"list","slot","title","cols":{"title"?:column,"subtitle"?:column,"value"?:column},"sort":{"col","dir":"asc"|"desc"},"filter"?:null|{"col","value"},"limit":1-200,"rule"?:true,"open"?:screenId,"edit"?:true,"reorder"?:numberColumn,"share"?:{"line":"{col} · {col}","date"?:"YYYY-MM-DD"|"D MMM"|"D MMM YYYY"|"ddd D MMM"|"dddd D MMMM","title"?},"scope"?,"where"?,"range"?}  reorder (needs "write") lets the user drag rows by a handle into their own order, stored in that number column (e.g. "position"); use it whenever order is the user's choice (priorities, a reading queue, a routine), never a stepper for order; it replaces sort (omit sort, groupBy and rule on that list). share adds a Share button that sends the shown rows as text. rule:true lets the user edit the sort and filter; open makes a tapped row open that screen for the row; edit:true (slot "write") lets the user tap a row to change it, or delete it with "delete" access (children are deleted too; with open, a pencil button edits)
- {"type":"button","label","style":"primary"|"secondary"|"link"} plus either "to":screenId|"back" (navigates) or "action":"start"|"finish" with "slot" (a flow slot: start inserts a row and goes to the flow screen, finish ends the open flow and goes home, asking about open children); primary is the one filled main action, secondary outlined, link a menu row
- {"type":"filter","slot","col":column,"periods"?:[...]}  narrows every stats, chart and list of that slot on the screen (max 2 per screen): a text, choice or tags col gives "All" plus chips; a date or datetime col gives a period switch and needs "periods": 2 to 5 of "today","week","month","year","last7","last30","last90","all", the first selected first
- {"type":"search","slot","cols":[1-4 text, choice, tags or longtext columns],"placeholder"?}  a search box that narrows every list, collection and stats of that slot on the screen (things people look up: books, recipes, notes)
- {"type":"calculator","title"?,"inputs":[1-8 {"key","label","kind"?:"number"|"currency"|"percent"|"whole","default"?,"min"?,"max"?,"step"?,"control"?:"field"|"stepper"|"slider"}],"outputs":[1-8 {"key"?,"label","expr","format"?:"number"|"currency"|"percent"|"whole","big"?:true,"note"?}],"save"?:{"slot","label"?,"cols":{key:numberColumn},"stamp"?:datetimeCol}}  live answers from typed numbers, nothing saved unless the user taps save. expr is arithmetic over input keys and earlier output keys: + - * / ^ ( ) and min max round(x,digits) floor ceil abs sqrt pow; a percent input is the number as typed, so 800% gain is "buy * (1 + gain / 100)". At most 2 big outputs. Put the user's own example numbers in default.
- {"type":"timer","from":datetimeCol,"seconds"?:n,"label"?} counts up from that column of the open flow row (on a flow screen) or of the enclosing row (in a card or line); with seconds it is a countdown that a "stamp" action on the column restarts (a rest timer)
- {"type":"progress","label","value":column or calc,"goal":number or column} a bar toward a goal; {"type":"note","text"}
where: up to 3 conditions [{"col","op":"eq"|"ne"|"gt"|"gte"|"lt"|"lte"|"has","value"}], all must hold; gt/gte/lt/lte need a number, date or datetime column, has a tags column. range: {"col": date or datetime column, "period": "today"|"week"|"month"|"year"|"last7"|"last30"|"last90"} keeps only that period (weeks start Monday, local time). No formulas; computed values come only from calc and VALUE.
calc (in a card or line title, subtitle, value or badge, or a progress value; add "label" up to 16 chars and "unit" up to 8): rollups over the enclosing row's children {"calc":"count"|"sum"|"avg"|"min"|"max"|"latest","of":childSlot,"col"?,"where"?,"range"?} and {"calc":"volume","of":childSlot,"a":col,"b":col} (sum of a times b); row values {"calc":"product"|"diff","a":col,"b":col} and {"calc":"elapsed","from":col,"to"?:col}; {"calc":"streak"|"days_since","of":slot,"col":dateCol,"where"?}. Use calc for volume, personal bests (max), sets done (count with where done eq 1), totals per trip.
scope: "open" makes a form/list/stats/collection follow the open flow of the ref's target slot (a form fills the ref in); "row" follows the row a screen was opened for (with list "open" or a node's "open"): on the slot's own screen that row, on a child slot (with a ref to it) its children. The slot needs a ref column.
- {"type":"collection","slot","scope"?:"open"|"row"|"parent","sort":{"col","dir"} or {"by":VALUE,"dir"},"where"?,"range"?,"limit"?:1-50,"empty"?:text,"layout"?:"stack"|"row"|"grid"|"scroller","columns"?:2-4,"groupBy"?:column,"groupTemplate"?:card,"template":node}  repeats the template per row; scope "parent", inside a template, is the enclosing row's children via the slot's ref. groupBy adds a header per value of a text or ref column; "$group" (in a groupTemplate action's set) is that value. Sort by a VALUE for "thirstiest first" ({"by":{"calc":"days_left","to":{"calc":"next_due","from":"last","every":"every"}},"dir":"asc"}).
- {"type":"card","title"?,"subtitle"?,"value"?,"badge"?,"layout"?:"column"|"row","children":[up to 6 of collection, card, line, toggle, stepper, action, timer, progress]}  a container for anything with parts (prefer cards to flat lists there). {"type":"line","title"?,"subtitle"?,"value"?,"children":[up to 3 toggle, stepper, action or timer]}  one compact row; for different controls per kind make the template a card holding one line per kind, each with its own when. Templates nest 3 deep.
- {"type":"toggle","col"} flips a boolean of the enclosing row; {"type":"stepper","col","step"?,"min"?,"max"?,"label"?} is -/+ on a number. Both need "write".
- {"type":"action","label","op":"insert"|"start"|"finish"|"stamp"|"update"|"delete","target":slot|"row","set"?:{col:value},"cols"?:[datetimeCols],"copy"?:{"from":slot,"to":slot,"set":{col:"$src.col"}},"style"?,"confirm"?,"when"?}  insert adds a row to slot target from set; start adds a flow row (with copy, the enclosing row's children in "from" are copied into the new flow's child slot "to": start a workout from a routine); finish ends the enclosing row (target "row") or a flow slot; stamp writes now into cols; update sets columns of the enclosing row (target "row": mark paid, watered now, move on, with Undo); delete of "row" deletes the enclosing row and its children (confirmed, with undo).
- tokens: text, title/subtitle/value/badge take "$row.col". In set a ref column takes only "$parent" (the enclosing row), "$open" (that slot's open flow row) or "$row"; other columns take a literal, "$now", "$row.col" or "$last.col" (same column of the newest row of that slot under the same parent, else newest anywhere, else empty; never for refs). Set both refs of a two-ref row.
- "when":{"col","op":"empty"|"notEmpty"} or {"col","op":"eq","value"} on any node or form field (col of the enclosing row) hides it while false, e.g. Done while done_at is empty.

Toolkit (compose these with the blocks: containers hold any node, also inside templates; 100 nodes per screen):
- shared on any toolkit node: gap and pad "none|xs|sm|md|lg|xl", surface "plain|card|sunk|accent", tone "default|muted|accent|good|warn|bad", align "start|center|end|stretch", width (child of a row: "fit" or 1-4), span (child of a grid: 1-4), when, open (a screenId, opened for the enclosing row; or {"app":slot} on a read slot: opens the installed app that fills that table), empty (text when a container or collection has nothing)
- containers (nest 4 deep, a template counts as a level): {"type":"stack","children":[1-12]}; {"type":"row","justify"?:"start|center|end|between","wrap"?,"children":[1-4]}; {"type":"grid","columns":2-4,"aspect"?:"square|wide|tall|auto","children":[2-12]}; {"type":"section","title","subtitle"?,"action"?:button|action,"collapsible"?:true,"children":[...]}; {"type":"scroller","children":[...]} (one sideways row); {"type":"pager","pages":[2-6 {"label","children":[...]}]} (swipeable cards with dots)
- elements: {"type":"text","text","role"?:"display|title|body|caption"}; {"type":"number","value":VALUE,"label"?,"unit"?,"format"?:"number|currency|percent|whole|duration","size"?:"md|lg|xl","trend"?:VALUE,"better"?:"up|down"} (better down: a fall is good, for spending or weight loss); {"type":"badge","text"|"value"}; {"type":"icon","emoji","size"?:"sm|md|lg"}; {"type":"ring","value":VALUE,"goal":VALUE,"label"?,"unit"?,"size"?}; {"type":"divider"}; {"type":"spacer","size"?:"sm|md|lg"}; {"type":"sparkline","of":slot,"x":dateCol,"y"?:numberCol,"agg"?,"bucket"?:"day|week|month","range"?,"where"?,"scope"?}; {"type":"heatmap","of":slot,"col":dateCol,"weeks"?:4-26,"value"?:{"agg","col"},"where"?,"scope"?} (a square per day; scope "parent" inside a template); {"type":"backlinks","of":slot,"ref":refCol,"template"?,"limit"?,"empty"?} (inside a template: the rows of "of" that point at the enclosing row, "mentioned in"); {"type":"insight","title"?,"a":{"of","date","col"?,"agg"?,"label"?},"b":{...},"lag"?:0|1,"bucket"?:"day|week"} (compares two figures over time on the device and says how they move together, or how many more days to log; lag 1: b the day after a)
- VALUE: a number, a "$row.col" token, a calc, or a table aggregate {"agg":"count|sum|avg|min|max|latest","of":slot,"col"?,"where"?,"range"?}; {"calc":"trend","agg","of","col"?,"period":"week|month"} (the change against the last period, for a number's trend); {"calc":"ratio","a":VALUE,"b":VALUE}; {"calc":"left","limit":VALUE,"used":VALUE}; {"calc":"next_due","from":dateCol,"every":numberCol} (a date); {"calc":"days_left","to":VALUE} (negative: overdue); {"calc":"days_since","from":VALUE} (a date: drawn "N days ago", "today"); {"calc":"projection","of","x","y","goal","by"} (where the trend lands by a date)
- data-shaped containers (on a screen, not in a template): {"type":"matrix","slot","x":{"col","by":"options|weekday|hour","from"?,"to"?},"y":{...},"cell":node,"add"?:true|"toggle","today"?:true,"nav"?:true} rows by columns from data: days by meals, weekday by hour (by weekday: a date, datetime or weekday column; by hour: a time column, from-to up to 12 hours; options: a choice column); add true opens a form with the cell filled in, "toggle" ticks or unticks in one tap; nav (over a date column) moves by week. {"type":"board","slot","col":choiceCol,"template":node,"move"?:true} a column per option, cards move between them. {"type":"calendar","slot","col":dateCol,"view":"month|week","mark"?:"dot|count|heat","template"?,"add"?:true}
- components, shortcuts that expand into the pieces above (screen level, not in templates): {"type":"stat_tiles","items":[2-6 {"label","value":VALUE,"unit"?,"trend"?,"format"?,"better"?}]} a grid of big numbers; "hero":{"type":"hero_number","value","label"?,"unit"?,"trend"?,"format"?,"better"?} a screen's hero; {"type":"quick_add","slot","fields":[1-3 columns],"submit"?,"scope"?} a short add form; {"type":"habit_grid","slot","habit":choiceCol,"col":dateCol,"weeks"?} a week of one-tap ticks, then a streak and heatmap per habit; {"type":"ring_set","slot":categories,"name"?,"limit":numberCol,"of":spends with a ref to slot,"col","date"?,"period"?:"month|week","rowOpen"?:screenId} a ring per category against its own limit, with what is left; {"type":"week_planner","slot","day":dateOrWeekdayCol,"slotCol":choiceCol,"show"?:col} days by options, tap a cell to fill it; {"type":"month_calendar","slot","col","show"?,"mark"?}; {"type":"kanban","slot","col":choiceCol,"title":col,"subtitle"?:col}; {"type":"goal_chart","slot","x":dateCol,"y":numberCol,"goal":VALUE,"by":"YYYY-MM-DD","unit"?} now, where the trend lands, goal line and projection; {"type":"detail_header","slot","title":col,"subtitle"?,"badges"?:[cols]} top of a screen opened for a row; {"type":"timeline","slot","col":dateCol,"title":col,"subtitle"?,"limit"?,"rowOpen"?} newest first beside their dates; {"type":"top_bars","slot","group":col,"agg","col"?,"title","range"?} biggest groups first

Design (answer the request, not a template; the examples in a request show the range, never copy one):
- Start from what the person does every day and what their data looks like. Name the shape in the brief ("Shape: planner"; combine at most two): calculator (answers worked out from typed numbers: home is a calculator block with their numbers as defaults, no history unless asked), checklist, collection (things kept and browsed), planner (things on days or times ahead), queue, log (records over time), session (a live activity with parts), dashboard (an overview of tables the person already fills).
- Give home the structure the data has, not the usual one: rows on days or times: matrix, week_planner or calendar; a status that moves: board; figures against limits: rings, ring_set; the one number that matters: a hero; ticks per day: habit_grid or heatmap; a goal by a date: goal_chart; looking back at a glance: sparkline or heatmap before any list; several tables: a grid or pager of tiles that open their apps. Stats, a button and a list is the wrong default: a list is for finding things.
- Home shows the answer first (the figure, the grid, what is due next), then the one main action. Vary the rest: header compact for tools, hero for one figure, none for a dashboard; sections to group; a sheet for a short add form; with 3 or more top-level destinations use "tabs" (home first) instead of link buttons on home, which are for 1-2 secondary destinations. Use only the screens the intents need: one screen is often right.
- Components are shortcuts: use one when it fits exactly, compose base pieces when it does not. The older blocks stay right where they fit (a form, a filtered history list, a calculator, session cards).
- Design like an app developer: domain words and the user's numbers, not generic fields; one primary button per screen at most; about 5 blocks per screen; every list sorted; lists of user-entered records get edit:true; things with a duration get a flow; things with parts get child slots.
Sessions of items (workout of exercises, trip of stops): the active screen has a count-up timer of the session, session stats, a collection of cards, one per item (child flow, added by a form), each with a calc badge or value (sets done, volume), its parts as compact lines (steppers, toggle), a "+ Set"-style insert copying $last, a rest countdown where rests matter, a Done finish hidden by when once finished and a link Remove, then one primary Finish button. Past sessions open a detail screen with the same cards. No flat list plus form where cards fit. Never say "I can't": build the closest version, say plainly what is not possible yet, and list it in <gaps>. When editing, keep everything not asked to change, including slots, column keys, screen ids and components.

Reply example for "workout tracker" (then the json block with the complete spec):
<brief>Shape: session + log (they train in live workouts and want progress). For someone lifting. Records: workouts (flow), exercises (child flow), sets (weight, reps, done). Intents: start a workout, log sets in a tap, review, see progress. Home: this week's sets as the hero, Start, a heatmap of training days. Screens: home, active, history, progress, detail; tabs. Defaults: + Set copies the last set; 90 s rest timer. Out of scope: routines.</brief>
Built Training Log: start a workout, add each exercise as a card, tick off sets and tap + Set to repeat the last one, then finish. I assumed you train in sessions of several exercises and want weights and reps, not units; say if you would rather log single sets.
<next>
Add a notes field to each workout
Show my heaviest lift per exercise
</next>
<gaps>
Saved routines to start a workout from
</gaps>`;

// Prompt size budget (Toolkit v2 PR D, docs/toolkit-v2-implementation.md "PR D"): before PR D the builder SYSTEM was
// 21,492 characters and the largest new-build prompt (SYSTEM plus checklist and recipes, schema not counted) 25,220.
// Neither may grow by more than 25%: SYSTEM is also what every edit (Haiku on the free path) reads, and the new-build
// context adds worked examples only while it stays under `build`. tests/unit/prompt.test.mjs enforces both.
// At most this many repair requests follow a build (0.18.0: 2; the second only for hard errors).
export const MAX_REPAIRS = 2;
export const PROMPT_BUDGET = { system: Math.floor(21492 * 1.25), build: Math.floor(25220 * 1.25) };

// What a NEW interface request carries after the schema: the checklist, the domain notes and 1 or 2 worked examples
// picked for the request (js/examples.js), each different in structure, within PROMPT_BUDGET.build.
export function buildContext(userText) {
  const head = `No interface exists yet; the user wants a new one. Write the <brief> first.\n\n${GENERAL_CHECKLIST}\n\n${formatRecipes(pickRecipes(userText))}`;
  let out = head;
  const intro = '\n\nWorked examples (other apps; they show the range of structures, so build what fits this request instead of copying one):';
  const shown = [];
  for (const e of pickExamples(userText, 2)) {
    const next = `${shown.length ? '' : intro}\n\n${formatExample(e)}`;
    if (SYSTEM.length + out.length + next.length > PROMPT_BUDGET.build) continue;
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
  // My Base counts each reply on this phone (js/ai-usage.js): free or own key, at the model that ran.
  const onUsage = (usage) => recordAiUsage({ path: server ? 'free' : 'own', model: model || (server ? freeModelFor(kind) : getModel()), usage });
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
      body: JSON.stringify({ kind, system: SYSTEM, messages, effort, device: deviceId(), model: model || freeModelFor(kind) }),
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
        model: model || getModel(),
        max_tokens: 16000,
        stream: true,
        output_config: { effort },
        fallbacks: 'default',
        system: SYSTEM,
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
      : buildContext(userText));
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
    const soft = !hard.length && o.spec ? [...lintSpec(o.spec, { shapes, build: isNew }), ...requirementErrors(o.spec).filter((m) => !reqBefore.has(m))] : [];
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

  if (free && !isNew) {
    // Free edits start on Haiku with no repair loop of its own: one look at the answer (js/edit-guard.js), and if it is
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
    reply: "Built Mileage Tracker. The home screen totals your miles and trips and shows the latest three, an Add a trip button opens a form for the date, miles and purpose, and All trips lists every one. You don't have a trips table yet, so the next step will offer to create one.",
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
          { type: 'list', slot: 'trips', cols: { title: 'purpose', subtitle: 'date', value: 'miles' }, sort: { col: 'date', dir: 'desc' }, limit: 50 },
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
      screensOf(spec)[0].blocks.push({ type: 'chart', slot: n.slot, title, kind: 'bar', x: t.key, y: y.key, groupBy: 'value', agg });
      return { reply: `Added a bar chart: "${title}". It uses the same table, so no new access is needed.`, spec, note: `Added chart by ${t.key}` };
    },
  },
  {
    chip: () => 'Add a notes field',
    applies: (spec) => { const f = firstOf(spec, 'form'); const n = f && spec.needs.find((x) => x.slot === f.slot); return !!n && !n.columns.some((c) => c.key === 'notes'); },
    match: /\bnotes?\b|\bcomments?\b/i,
    run: (spec) => {
      const f = firstOf(spec, 'form');
      spec.needs.find((x) => x.slot === f.slot).columns.push({ key: 'notes', kind: 'text', label: 'Notes' });
      f.fields.push({ col: 'notes', label: 'Notes', placeholder: 'Anything to remember' });
      return { reply: 'Added a Notes field to the form. It needs one more text column in your table, so the next step will offer to add it. Existing rows are kept.', spec, note: 'Added notes field' };
    },
  },
];

export function scriptedSuggestions(spec) {
  return EDITS.filter((e) => { try { return e.applies(spec); } catch { return false; } }).map((e) => e.chip(spec)).slice(0, 4);
}

// Returns {reply, spec?, note?}. spec is a changed copy; the caller validates and versions it.
export function scriptedEdit(text, spec) {
  const usable = EDITS.filter((e) => { try { return e.applies(spec); } catch { return false; } });
  const hit = usable.find((e) => e.chip(spec) === text) || usable.slice(1).find((e) => e.match.test(text)) || (EDITS[0].match.test(text) ? EDITS[0] : null);
  if (!hit) {
    return { reply: 'No API key is set, so I can only handle the example requests below. Add a key (the key icon on Home) for free-form changes.' };
  }
  return hit.run(clone(spec));
}

// SHA-256 (hex) of the system prompt. The server only accepts prompts whose hash is in
// ops_config.allowed_prompt_hashes (see docs/ai-server.md).
export async function promptHash() {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(SYSTEM));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
