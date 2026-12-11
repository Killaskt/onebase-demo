# Toolkit v2: exact spec shapes (approved 2026-12-11)

**Built in 0.14.0 (PR A):** the five containers (`stack`, `row`, `grid`, `section`, `scroller`), the seven elements (`text`, `number` with `trend` and `better`, `badge`, `icon`, `ring`, `divider`, `spacer`), shared attributes, collection layouts, the value grammar (`$row.col`, today's calcs, table aggregates, `trend`, `where has`), screen headers (`band`, `compact`, `hero`, `none`), `tags` and `longtext` columns, design tokens, nested addressing, the lint additions (grid of one, crowded row, ring without goal, several heroes, header `none` without a title, empty section) and the `addMinVersion` helper. Not built yet: `sparkline`, `heatmap`, `matrix`, `board`, composites, and the builder prompt (PR D).
**Built in 0.15.0 (PR B):** `matrix`, `board`, `calendar`, `heatmap`, `sparkline`, column kinds `time` and `weekday`, the `update` action (set columns on the enclosing row, with an undo toast), `backlinks`, screens with `present: "sheet"`, line-chart `goal` and `projection`, derived values (`ratio`, `left`, `next_due`, `days_left`, `projection`) and sort by value (`sort: {by, dir}`). Not built: donut/area/scatter charts, bar `stack`, `update` on matching rows, backlinks outside a template, and the builder prompt (PR D).
**Built in 0.16.0 (PR C):** `pager` (2-6 pages, dots, scroll-snap, keyboard), `start` with `copy {from, to, set}` (atomic, undo toast, "Already started" when open), `insight` (deterministic, on the device, no model call; needs 7 paired buckets) and `open: {app: slot}` (owner rule; chooser or a calm message). Not built: swipe-between-screens nav, the builder prompt (PR D).
**Built in 0.17.0 (PR D):** prebuilt components (`stat_tiles`, `hero_number`, `quick_add`, `habit_grid`, `ring_set`, `week_planner`, `month_calendar`, `kanban`, `goal_chart`, `detail_header`, `timeline`, `top_bars`; stored short, expanded when validated or drawn) and a builder prompt that composes the toolkit. Not built: `photo_gallery` (photos later). Deviations in `docs/toolkit-v2-implementation.md` "PR D log".


Status: approved by Shaz 2026-12-11 with three additions (tags, long text, backlinks) and photos moved to a later PR.
Nothing here is built yet; each piece is marked as built in `docs/toolkit-v2-implementation.md`. Once approved, this file is the
contract that the validator (`js/spec.js`), renderer (`js/render.js`), lint (`js/lint.js`) and builder prompt
(`js/agent.js` SYSTEM) implement. The brief and the reasons behind it are in `docs/toolkit-v2.md`.

## Design rules

1. **Additive.** Every existing node keeps its exact meaning. Old specs render the same (regression tests on all
   gallery and seed specs). New pieces need `"minVersion": "0.14.0"` or later; lint adds it when missing, as it does today.
2. **One tree.** A screen is a list of nodes. A node is a **container**, an **element**, or one of today's **blocks**.
   Containers hold any node. Elements and blocks can sit in any container, card, tile, cell or template.
3. **Names, not numbers.** The model picks names (`gap: "md"`, `role: "title"`, `tone: "good"`). The renderer owns the
   pixels, type sizes and colours, scales them by the look's density, and keeps touch targets at 44 px or more.
4. **One value grammar.** Anything that shows a figure takes a **value source** (below). The same grammar works at
   screen level (over a whole table) and inside a template (over the enclosing row and its children).
5. **Prebuilt components are expansions.** A component such as `stat_tiles` expands, in a pure function, into base
   pieces before validation and drawing. The renderer only knows base pieces and today's blocks.
6. **Data never leaves the device.** No new piece needs a server or sends rows to a model.

## Shared attributes (allowed on every container and element)

| Attribute | Values | Default |
| --- | --- | --- |
| `gap` | `none` `xs` `sm` `md` `lg` `xl` | `md` (containers) |
| `pad` | `none` `xs` `sm` `md` `lg` `xl` | `none` (`md` with a surface) |
| `surface` | `plain` `card` `sunk` `accent` | `plain` |
| `tone` | `default` `muted` `accent` `good` `warn` `bad` | `default` |
| `align` | `start` `center` `end` `stretch` | `stretch` |
| `width` (child of a `row`) | `fit` or 1 to 4 (share of the leftover width) | `1` |
| `span` (child of a `grid`) | 1 to 4 | `1` |
| `when` | as today: `{col, op: empty or notEmpty}` or `{col, op: "eq", value}` | — |
| `open` | a screen id, opens the screen for the enclosing row as `list.open` does today | — |

Pixel values (scaled by density: roomy ×1.15, compact ×0.85): `xs` 4, `sm` 8, `md` 12, `lg` 16, `xl` 24.

## Containers

```jsonc
{"type":"stack","children":[node, ...]}                        // top to bottom (1-12 children)
{"type":"row","wrap"?:true,"justify"?:"start|center|end|between","children":[...]}   // side by side, 1-4 children; wraps below ~280 px
{"type":"grid","columns":2|3|4,"aspect"?:"square|wide|tall|auto","children":[...]}  // tiles; drops to 2 columns under ~360 px
{"type":"section","title":text,"subtitle"?,"action"?:button|action,"collapsible"?:true,"children":[...]}
{"type":"scroller","children":[...]}                            // one row that scrolls sideways (cards, chips)
{"type":"pager","pages":[{"label":text,"children":[...]}, ...]} // 2-6 swipeable pages with dots
```

**`collection` is generalised; there is no new `repeat` type.** It gains `"layout": "stack" | "row" | "grid" | "scroller"`
(default `stack`, today's behaviour), and `"columns"` for a grid. Its `template` may be any node, not only `card` or
`line`, so a collection laid out as a grid with an `image` + `text` template is a photo gallery.

### Data-shaped containers

```jsonc
// Rows by columns. Each axis comes from a choice column's options, the days of the current week, or hours.
{"type":"matrix","slot":"meals",
 "x":{"col":"day","by":"weekday"},          // by: "options" (choice col) | "weekday" (date, datetime or weekday col) | "hour" (time col, with "from","to")
 "y":{"col":"meal","by":"options"},
 "cell":node,                                // drawn once per row in that cell (usually a line or text); stacked when several
 "add"?:true,                                // tapping an empty cell opens a sheet form with x and y filled in
 "today"?:true}                              // highlight today's column or row

// A column per option of a choice column; cards move between columns.
{"type":"board","slot":"applications","col":"stage","template":card,"move"?:true,"sort"?,"where"?}

// Month or week view from a date column.
{"type":"calendar","slot":"classes","col":"date","view":"month"|"week","mark"?:"dot"|"count"|"heat","open"?:screenId,"template"?:node}
```

## Screens and navigation

```jsonc
{"id":"home","title":"Today","header"?:"band"|"compact"|"hero"|"none","hero"?:node,"present"?:"page"|"sheet","blocks":[...]}
```

- `header`: `band` is today's Layout B (the default for the home screen); `compact` is a plain title row; `hero` puts one
  big node (a `number` or an `image`) in the coloured band; `none` hides the header, for a dashboard.
- `present: "sheet"`: navigating to the screen opens it as a bottom sheet over the current one. This is how forms pop up.
- Tabs are unchanged. A spec-level `"nav": "tabs" | "pager" | "none"` is proposed; `pager` makes the tab screens
  swipeable pages. It is **deferred to the swipe-gestures PR**, so the two don't fight over gestures.

## Elements

```jsonc
{"type":"text","text":"Hello $row.name","role"?:"display|title|body|caption","tone"?}
{"type":"number","value":VALUE,"label"?,"unit"?,"format"?:"number|currency|percent|whole|duration","size"?:"md|lg|xl","trend"?:VALUE,"better"?:"up|down"}  // trend: shows an arrow and the change; better "down" (default "up") makes a falling trend good, a rising one bad (spending, weight loss)
{"type":"badge","text"|"value","tone"?}
{"type":"icon","emoji":"🌿","size"?:"sm|md|lg"}
{"type":"image","col":photoCol,"aspect"?,"fit"?:"cover|contain"}
{"type":"ring","value":VALUE,"goal":VALUE,"label"?,"unit"?,"size"?:"sm|md|lg"}             // over the goal shows full plus a warn tone
{"type":"sparkline","of":slot,"x":dateCol,"y"?:col,"agg"?,"bucket"?:"day|week|month","range"?,"where"?,"scope"?}
{"type":"heatmap","of":slot,"col":dateCol,"weeks"?:4-26,"value"?:{"agg","col"},"where"?,"scope"?}   // a GitHub-style square per day
{"type":"field","col":col,"label"?}                             // edit one column of the enclosing row in place (text, choice, date, number)
{"type":"backlinks","of":slot,"ref":refCol,"template"?:node,"limit"?,"empty"?}  // rows of `of` whose ref points at the enclosing row ("mentioned in"); PR B
{"type":"divider"} {"type":"spacer","size"?:"sm|md|lg"}
```

Kept as they are: `toggle`, `stepper`, `action`, `timer`, `progress` (the bar), `note`, `button`.
Cut from the earlier draft, as covered by the above: `chip` (a badge, or a filter), `avatar` (an image or icon),
`empty` (every container and collection takes `"empty": text`), `link` (a `button` with `style: "link"`, plus `open`).

### New column kinds

- `"tags"`: several labels per row ("work, health"), stored as a JSON array of strings in a text column. A form shows
  chips with an add box that suggests tags already used. `filter` on a tags column shows a chip per tag; `where` gains
  `{"col","op":"has","value"}`; a `badge` of a tags column shows one chip per tag. (PR A)
- `"longtext"`: notes and journal entries. A multi-line box in forms; a `text` element shows it as paragraphs; in a list
  `subtitle` it shows a one-line preview. Line breaks kept, no markdown. (PR A)
- `"time"` (HH:MM, for timetables) and `"weekday"` (1–7, Monday first; repeating weekly entries). (PR B)
- `"photo"`: later PR (see Photos).

## Value sources (VALUE)

A VALUE is one of:

1. a literal number or string, or a token `"$row.col"` (inside a template);
2. today's `calc` objects, unchanged: `count`, `sum`, `avg`, `min`, `max`, `latest`, `volume`, `product`, `diff`,
   `elapsed`, `streak`, `days_since`. Child rollups also gain `"range"`, so a ring can show *this month's* spend for
   the enclosing category;
3. **new: a table aggregate** usable anywhere: `{"agg":"count|sum|avg|min|max|latest","of":slot,"col"?,"where"?,"range"?,"scope"?}`;
4. **new derived calcs:**

| calc | Shape | Gives |
| --- | --- | --- |
| `trend` | `{"calc":"trend","agg","of","col"?,"period":"week|month"}` | this period against the last one: value plus change (%) |
| `ratio` | `{"calc":"ratio","a":VALUE,"b":VALUE}` | a ÷ b (shown as a percent with `format`) |
| `left` | `{"calc":"left","limit":VALUE,"used":VALUE}` | limit − used (budgets) |
| `next_due` | `{"calc":"next_due","from":dateCol,"every":numberCol}` | last date plus the interval in days (plants, chores) |
| `days_left` | `{"calc":"days_left","to":VALUE}` | whole days until a date; negative means overdue (drawn as the number and a small "days overdue", or "due today") |
| `days_since` (or `ago`) | `{"calc":"days_since","from":VALUE}` | whole days since a date (0.18.0): "12 days ago", "1 day ago", "today" |
| `projection` | `{"calc":"projection","of":slot,"x":dateCol,"y":col,"goal":VALUE,"by":VALUE}` | where the trend lands by the date, and the gap to the goal |

`days_left` and `next_due` give dates or day counts that `sort` can use, so "thirstiest first" is a collection sorted
by `next_due`.

## Actions

Today's `insert`, `start`, `finish`, `stamp` and `delete` are kept. New:

```jsonc
{"type":"action","op":"update","target":"row","set":{"stage":"Interview"}}    // move a board card, mark as paid
{"type":"action","op":"start","target":"workouts","copy":{"from":"routine_items","to":"exercises","set":{"name":"$src.name","weight":"$last.weight"}}}
```

`copy` starts a flow and copies the enclosing row's children (from a template table such as routines) into the new
flow's child table, with `$src.col` for the copied row. This is what "start a workout from a routine" needs. A board
with `move: true` uses `update` internally.

## Charts

`chart` gains `kind: "donut" | "area" | "scatter"` and `"stack": col` on bars, plus `"goal": VALUE` (a goal line) and
`"projection": true` (a dashed line to `by`). Existing kinds are unchanged.

## Cross-app data

No new mechanism is needed. Slots already bind to the user's tables at install, and the builder already receives the
user's table schema, so a dashboard app declares read-only slots on tables other apps fill. Changes:

- The builder prompt says so explicitly, with an example dashboard.
- A tile can open the app that owns a table: `"open": {"app": slot}` opens the installed interface that writes that bound table.
- **The eval has to pass a schema.** `run.mjs` sends `schema: []`, so `my-day` cannot use existing data in the eval.
  The north-star prompts get an optional `schema` (my-day: sleep, spending, workouts, habits) that `run.mjs` passes on.
  The baseline ran without it, so my-day's baseline is "no data to show". The after run must use it, and my-day's
  baseline should be rerun with it for a fair comparison (about 5¢).

## Photos (moved to a later PR, Shaz 2026-12-11)

Use case: progress photos and "my stuff" collections (plants, recipes, wardrobe, wine, books, home inventory). Not
needed by the ten north-star prompts (plants works with an icon), and it brings storage and backup-size work, so it is
its own PR right after Toolkit v2. `image`, the `photo` kind and `photo_gallery` wait for it.

A `photo` column holds an id. Pictures are downscaled on the device (as photo import does today) and kept in a local
store next to the database, never sent anywhere. Backups include them, so backup size and the 30-day nudge copy have to
cover that. Deleting a row deletes its pictures. This is the heaviest new piece and lands last among the structures.

## Prebuilt components (expansions)

Each expands into base pieces (pure function `expandComponents(spec)` in a new `js/components.js`, tested on its own).

| Component | Expands to |
| --- | --- |
| `stat_tiles` `{items:[{label, value, unit?, trend?}]}` | `grid` (2 or 3 columns) of `number` |
| `hero_number` `{value, label, unit?, trend?}` | screen `hero` with a `number` |
| `quick_add` `{slot, fields:[1-2 cols]}` | a one-line `row`: fields plus an Add action |
| `habit_grid` `{slot (habits), log (ticks), col}` | `collection` of `line` (name, `heatmap`, toggle for today, streak) |
| `ring_set` `{slot (categories), of (spends), col, limit}` | `collection` in a `grid` of `ring`s with `left` |
| `week_planner` `{slot, day, slotCol}` | `matrix` (weekday × options) with `add` |
| `month_calendar` `{slot, col}` | `calendar` month view |
| `kanban` `{slot, col, title}` | `board` with `move` |
| `photo_gallery` `{slot, photo, title, badge?}` | `collection` `grid` of `image` + `text` + `badge` |
| `goal_chart` `{slot, x, y, goal, by}` | `number` (current), `chart` with `goal` + `projection`, a `text` with the gap |
| `insight` `{a, b}` (two slots and columns) | a card that runs the local compare (`js/insight.js runCompare`) and states the result, or "log N more days" |
| `detail_header` `{photo?, title, badges}` | `stack` (image, title text, row of badges) |
| `timeline` `{slot, col}` | `collection` grouped by day with a rule line |
| `top_bars` `{slot, group, agg, col, n}` | `chart` bar, grouped, top N |

Today's `list`, `form`, `stats`, `chart`, `collection`, `card`, `line`, `calculator`, `filter`, `search` are already
"prebuilt". They stay first-class blocks, not expansions, so no old spec changes.

## Limits

- 100 nodes per screen (from 60).
- Containers nest 4 deep; templates still nest 3 deep, and a container inside a template counts toward 4.
- Row: 4 children. Grid: 12 children, or a collection's rows. Board: up to 8 options. Matrix: up to 7 × 12 cells.
- Pager: 6 pages.

## Lint additions (warnings sent back to the model)

- A grid of one tile.
- A row with more than 3 elements that hold text.
- A ring without a goal.
- A heatmap on a non-date column.
- A matrix whose axis column is not a choice, weekday, date or time column.
- A board on a non-choice column.
- A `hero` header with more than one hero node.
- A screen with no primary content above the fold: the first node is a section with nothing but a button.
- Two screens with the same structure in one app (a hint, not an error).
- `header: "none"` on a home screen with no title text.

## Each north-star prompt against this list

| Prompt | Buildable after v2? | Still missing |
| --- | --- | --- |
| my-day | Yes: grid of `number` / `sparkline` / `heatmap` tiles over bound tables, `open` app | eval schema (above) |
| habit-squares | Yes: `habit_grid` | — |
| meal-week | Yes: `matrix` with `add`; the shopping list as a collection of meal ingredients | auto-merging duplicate ingredients |
| job-hunt | Mostly: `board` + `update`, a follow-up list sorted by `days_left` | **reminders** (later work) |
| budget-left | Yes: `hero_number` with `left`, a `ring_set` | — |
| plants-photos | Mostly: `photo_gallery` sorted by `next_due`, a stamp action "Watered" | **reminders** (later work) |
| weight-goal | Yes: `goal_chart`, `quick_add` | — |
| coffee-sleep | Yes: two `quick_add`s and an `insight` card (local statistics, no AI call) | a plain-language explanation needs in-app AI (later) |
| timetable | Yes: `matrix` (weekday × hour) on `weekday` and `time` columns, a due list | — |
| routines | Yes: routine cards with `start` + `copy` | — |

## Decisions (Shaz, 2026-12-11)

1. Lists approved, with the cuts (`chip`, `avatar`, `empty`, `link`) and three additions: `tags`, `longtext`, `backlinks`.
2. Photos: a later PR, right after Toolkit v2.
3. Swipe gestures (and `nav: "pager"`) after Toolkit v2. The in-screen `pager` container stays in PR C.
4. Free builds model: still decided by the four-arm test at the end.
5. PR A may start.
