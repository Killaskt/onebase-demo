# App-like interfaces: slice 1 (screens, navigation, immersive look)

Decided by Shaz on 2026-11-28 (OneBase Plan & Roadmap, decision 10). Goal: the demo shows that a
mini app generated over your own data can look and behave like a real app, not one stacked form.

Out of this slice (next): workout sessions (`ref` column kind, start/finish), charts by week,
`derive`, `bignumber`.

## 1. Spec format (v2, still closed vocabulary)

A spec has **either** top-level `blocks` (v1, still valid, rendered as one screen) **or** `screens`:

```json
{
  "name": "Training Log", "icon": "🏋️", "color": "#2b8a3e", "description": "...",
  "needs": [ ... unchanged ... ],
  "screens": [
    { "id": "home", "title": "Training", "blocks": [ ... ] },
    { "id": "log", "title": "Log a set", "blocks": [ ... ] }
  ]
}
```

- 1 to 8 screens. The first one is home. Ids are identifiers, unique, and not `back`.
- Each screen has a non-empty `title` and 1 to 8 blocks.
- Every screen other than home must be reachable: some `button.to` or `form.then` points at it.
- Shared helpers in `js/spec.js`: `screensOf`, `homeScreenId`, `screenById`, `allBlocks`, `blockAt`.
  A block is addressed by a ref string `"<screenId>.<index>"` (for example `"home.0"`).

### New block: `button`

```json
{ "type": "button", "label": "Log a set", "to": "log", "style": "primary" }
```

- `to`: a screen id, or `"back"`.
- `style`: `primary` (one filled full-width button: the screen's main intent), `secondary`
  (outlined), or `link` (a list row with a chevron, for menus like "History ›"). Default `primary`.
- No URLs, no free-form actions.

### Form: optional `then`

`{ "type": "form", ..., "then": "back" }` navigates after a successful save: a screen id or `"back"`.
This is the "complete the intent, return to where you came from" pattern.

## 2. Navigation and lifecycle (app shell)

- Each open interface has a screen stack, starting at home. `to: id` pushes, `back` pops.
- Sub-screens show a minimal header with a back arrow and the screen title. Home shows the
  interface's own large title with its icon. No OneBase chrome.
- **Resume:** the stack per interface, and which interface was open, are remembered on the device
  (`localStorage`, per-viewer UI state only; never data). Reopening the app or the interface returns
  to the same screen. If an edit removes that screen, fall back to home.

## 3. Immersive chrome

Inside an interface there is no OneBase top bar, no "Home" back button, no Interface/Agent toggle
and no tab bar. The only OneBase control is a **low-key edge tab**: a thin, semi-transparent handle
on the right edge, vertically centred, with a large invisible hit area. It pulses once the first
time it is ever shown.

Tapping it (or swiping left from it) opens a **side drawer** from the right with:

- the interface icon and name
- **Edit with agent**: opens the agent chat as a tall bottom sheet over the live interface, so
  changes show behind it (version bar with Undo and History stays at the top of that sheet)
- **Home**: back to OneBase Home
- **Data & bindings**, **Version history**, **Uninstall**

The save-error banner still appears over everything when a save fails (data safety wins over looks).

## 4. Agent: app-developer-aware generation

The prompt teaches the model to design like an app developer:

- Think in **intents**: what does the user come to do? Each main intent gets a clear place and one
  primary button.
- Default shape for anything that logs data: **home** (summary stats, one primary button for the
  main intent, recent items, link rows to other screens), an **entry** screen (the form, with
  `then: "back"`), and a **history/progress** screen when there is a date plus a number.
- One primary action per screen; at most about 5 blocks per screen.
- Never answer "single screen only" or "I can't" when the catalog comes close. Build the closest
  version and say plainly what is not possible yet.
- The training log is the worked example in the prompt.

## 5. Render model (RN-6, `js/render-model.js`)

Drawing is split from data so the web and the iPhone app show the same numbers. `render-model.js` is browser-free: it
turns a block (or toolkit node) plus the database into a plain JSON object, and each platform draws it. The web turns
the model into HTML (`render.js`, `render-toolkit.js`, byte-identical to before; guarded by `toolkit-regression` and
`tests/unit/render-model.test.mjs`). The phone turns it into React Native views (`mobile/src/render/`, RN-6 slice 2) and handles taps with `js/render-actions.js`.

Entry points: `screenModel(iface, screenId, {filters, now, closed, row})` gives `{ id, title, header, hero, blocks }`;
`blockModel(b, ref, iface, ctx)` and `nodeModel(n, addr, env)` give one block or node (`modelEnv(iface, ctx)` makes the
env). Every model carries `type` and `ref` (the address: `home.2`, `home.1/0`, `home.hero`). Actions are
`{ act, args }` descriptors (`edit-row {block,row}`, `open-row {to,row}`, `filter-set {block,value}`, `submit-form {block}`,
`go {to}`, `open-app {slot}`), the same names the web puts in `data-act`. Never HTML.

| type | shape |
| --- | --- |
| `number` | `{ shared, size, label, value (text or null), unit, unitIsCaption, phrase: {late}\|null, trend: {dir, tone, arrow, text, aria}\|null, chars, aria }` (`ring`, `text`, `badge`, `icon`, `divider`, `spacer` are alike; `shared` is `{gap,pad,surface,tone,align}`) |
| `stack` `row` `scroller` `grid` | `{ shared, children: [{ addr, cell: {kind:'width',width,stack}\|{kind:'span',span}\|null, content: model }], empty, justify?, wrap?, columns?, aspect? }` |
| `section` | like a container plus `title, subtitle, collapsible, open, action` |
| `stats` | `{ title, items: [{ label, value }] }` (values already formatted) |
| `chart` | `kind: 'line'`: `points: [{ x, y, xLabel, yLabel }], maxIndex`; `'bar'`: `bars: [{ label, value, valueLabel, pct }]`; `'empty'`: `emptyText`; `'goal'`: a line plus raw `rows` (the web still draws the goal line and projection itself) |
| `list` | `{ title, rows: [{ id, title, subtitle, subtitleClamp, value, rank, label, open, edit }], empty, reorder, rule: {text, action}\|null, share }` |
| `filter` | `kind: 'period'` (segmented) or `'value'` (chips, "All" first, `tall` for tags): `{ label, ariaLabel, options: [{ value, label, on, action }] }` |
| `search` | `{ text, placeholder, ariaLabel, cols, clear }` |
| `form` | `{ title, submit, logSheet, blocked (a note, or null), fields: [{ col, label, kind, required, options, control, min, max, step, placeholder, value, suggestions, when }], stamp, action }` |
| `button` | `{ label, style, action }` |

Not yet modelled (come back `{ unsupported: true }`, web unchanged): `pager`, `insight`, `matrix`, `board`, `calendar`,
`heatmap`, `sparkline`, `backlinks`, `collection`, `card`, `calculator`, `timer`, `progress`, `action`, `note`.
The web still draws the form's HTML, the list rule panel, goal charts and link-button groups itself; it uses the model
for the form's scope note, starting values and suggestions.

### Actions (`js/render-actions.js`)

The `{ act, args }` descriptors in a model are handled by plain functions the phone calls (the web keeps its own
`data-act` handlers in `app.js` and does not import this file). Browser-free; nothing returns HTML.

View state (kept by the caller, in memory, as on the web): `view = { stack: ['home', 'detail:12'], filters: { 'history.1': 'year', 'history.0': 'typed text' } }`.
A stack entry is `screen` or `screen:rowId`. `initialView(iface)`, `normalizeView`, `currentScreen(iface, view)` (`{ id, row }`,
what `screenModel(iface, id, { row, filters })` takes), `tabScreens(iface)`.

`perform(iface, view, action, payload)` is the one entry point. Every call returns the NEW view (a copy) and never throws for
input a person can cause:

| result | shape |
| --- | --- |
| done | `{ ok: true, view, message?, rowId?, table? }` (`message` is a short toast text such as `Saved to games`) |
| refused | `{ ok: false, message, view }` (the view is unchanged) |
| not handled | `{ ok: false, message: 'Not on the phone yet.', unsupported: true, view }` |

| act | args (payload) | does |
| --- | --- | --- |
| `submit-form` | `{ block }` (`payload.values`: `{ column: text }`) | `render.js` `submitForm`: the web's validation, coercions, stamp and position rules, then `INSERT` into the bound table; applies the form's `then`. Dates must be real dates here (the web leaves that to the browser's picker). `rowId` is the new row. |
| `filter-set` | `{ block, value }` | period of a date filter, or a value (`''` = All); invalid periods are refused |
| `search-set` / `search-clear` | `{ block }` (`payload.text`) | search text lives in `view.filters[ref]` |
| `go` | `{ to }` (`'back'` pops) | push a screen |
| `open-row` | `{ to, row }` | push `to:row`, a detail screen for that row |
| `open-tab` | `{ screen }` | phone only: replace the stack with a tab's screen |
| `flow-start` / `flow-finish` | `{ slot }` | `startFlow` (goes to the flow's screen) / `finishFlow` (back to home; refused with a message while child rows are open) |

| `edit-row` | `{ block, row }` | the list's `edit` descriptor (only a list with `edit: true` on a writable slot). Returns `sheet: { block, slot, row, table, label, canDelete, fields }`, the web's `editFields` pre-filled; the phone draws the sheet |
| `update-row` | `{ block, row }` (`payload.values`) | phone only (the sheet's Save): `render.js` `updateRow`, the web's coercions; typed dates must be real dates, as in a form |
| `delete-row` | `{ block, row }` (`payload.confirm`) | phone only (the sheet's Delete): `rows.js` `deleteImpact` then `deleteRows`. A blocked delete is refused with the reason; a row with linked rows comes back `{ ok: false, needsConfirm: true, summary }` until asked again with `confirm: true`. Success returns `undo: { label, captured }` and drops detail screens whose row is gone |
| `undo` | `{}` (`payload.captured`) | phone only: `rows.js` `restoreRows` with the `captured` rows from the delete (same ids); a second Undo is refused |

The caller keeps the sheet and the Undo toast (8 seconds, as the web): `perform` stays a pure function of its arguments.

Not handled yet (the model has no phone handler): `edit-rule`, `list-share`, `open-app`, row controls.

### First run on the phone (`mobile/src/store.js`, `mobile/src/app/welcome.tsx`, `js/native-apps.js`)

A new install has no apps. Three screens: goal (Fitness, Money, Something else), data (what that goal can bring; Apple Health
and file import are shown disabled, "coming soon"; "I'll type it in" works), then the app. `finishFirstRun(goal, data)` installs a
ready-made spec with no AI call and no network, and records `first_run = done` in the `_ob_meta` table of the database (not
AsyncStorage). Fitness is `FITNESS_SPEC` in `js/native-apps.js`, bound to the Apple Health tables (`workouts`, `steps_daily`,
`body_weight`, created with `ensureConnector(HEALTH)`), so Health rows land in the same app later. Money is the Spend Log starter on
an empty `expenses` table. Something else installs the starters with sample data, as the web does. A database that already has
apps but no mark (an earlier build) counts as done.
