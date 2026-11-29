# App-like interfaces: slice 3 (tab bar, filters, edit/delete, gap log)

Decided by Shaz on 2026-11-28 (roadmap decision 13: options A + C). Apps feel patched together
because the block set is too small. This slice adds the three pieces his iPhone test asked for,
plus a log of everything the agent could not do.

App Store note (see the Notion research page): the vocabulary must stay declarative. Everything
here is a closed choice. There is no formula or expression language.

## 1. Bottom tab bar

```json
"tabs": [
  { "screen": "home", "label": "Today", "icon": "🏠" },
  { "screen": "history", "label": "History", "icon": "🕘" },
  { "screen": "progress", "label": "Progress", "icon": "📈" }
]
```

- Optional, top level, v2 specs only. 2 to 5 tabs. The first tab must be the home screen.
- `screen` is an existing screen id, unique among tabs. `label` is short text. `icon` is one emoji.
- A tab screen counts as reachable.
- The bar shows at the bottom whenever the current screen is a tab screen at the root of the
  stack. Tapping a tab replaces the stack with that screen. Pushed screens (a form, a detail)
  hide the bar and show the back arrow as today.
- Tab screens show the large title style (like home), not a back arrow.
- The flow "Resume" bar sits above the tab bar.

## 2. Filters and time ranges

### 2a. Fixed, written into a block
On `stats`, `chart` and `list` blocks:

```json
"where": [ { "col": "area", "op": "eq", "value": "Legs" } ],
"range": { "col": "at", "period": "week" }
```

- `where`: up to 3 conditions, all must hold. `op` is one of `eq`, `ne`, `gt`, `gte`, `lt`, `lte`.
  `value` is a string or number. `gt`/`gte`/`lt`/`lte` need a number, date or datetime column.
- `range.col` is a date or datetime column. `period` is one of `today`, `week`, `month`, `year`,
  `last7`, `last30`, `last90`.
- Weeks start on Monday. All periods use the device's local time. (Assumption, recorded as an open
  question in the tracker.)
- A list's existing `filter` (one equality, editable in the rule sheet) still works and combines
  with `where`.

### 2b. Chosen by the user: the `filter` block

```json
{ "type": "filter", "slot": "sets", "col": "area" }
{ "type": "filter", "slot": "sets", "col": "at", "periods": ["week", "month", "year", "all"] }
```

- With a text column: a row of chips, "All" plus each distinct value in that column.
- With a date or datetime column: a segmented control of periods. `periods` is 2 to 5 of the
  period names above plus `all`. The first one is selected to begin with.
- It applies to every `stats`, `chart` and `list` block on the same screen that uses the same
  slot. Scoped blocks (`open`/`row`) keep their scope and add the filter.
- The choice is remembered per screen while the app is open. It is not written into the spec.
- At most 2 filter blocks per screen.

## 3. Edit and delete rows

- `"edit": true` on a `list` block. The slot must have write access.
- Tapping a row opens an edit sheet with one field per column of the slot (ref columns are not
  shown), pre-filled. Save updates the row. Delete asks for confirmation first.
- If the list also has `open`, tapping the row still opens the detail screen and a small pencil
  button on the row opens the edit sheet.
- Deleting a row that other bound rows point to (a session with sets) says how many linked rows go
  with it and deletes them too, in one transaction. Nothing else is ever deleted.
- "Write" access now means add, change and delete. The binding sheet says so.

## 4. Gap log (option C)

- In its reply the model adds `<gaps>` with one short line per thing the user asked for that the
  vocabulary cannot do (for example "bottom navigation bar", "charts filtered to one activity").
  Omitted when there is nothing.
- `askModel` returns `gaps: string[]`. The app stores each one on the device in a hidden
  `_ob_gaps` table with the date and the interface name.
- My Data shows "Things OneBase couldn't do yet" with the list and a Copy button, so the owner
  can send it back. Nothing is uploaded.
