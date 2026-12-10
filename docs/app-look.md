# App look (S2)

An app can say how it looks with five closed choices in its spec. People and the agent pick from these; nobody picks a
colour per element. Decided with Shaz on 2026-12-10 (Notion: Modules design page, story S2).

```json
"look": { "hue": 25, "mood": "bold", "surface": "sheet", "shape": "sharp", "density": "compact" }
```

| Key | Values | What it changes |
| --- | --- | --- |
| `hue` | whole number 0–359 | The one colour. The background tint, header, accent and readable text are all derived from it. |
| `mood` | `calm`, `bold`, `dark` | Calm: tinted page, dark header text. Bold: a full-colour header. Dark: a dark base with colour accents. |
| `surface` | `sheet`, `cards`, `flat` | Sheet: the body on one white sheet. Cards: one card per block. Flat: blocks on the page, split by hairlines. |
| `shape` | `soft`, `sharp` | Corner radius and button shape. Sharp also sets the title in uppercase. |
| `density` | `roomy`, `compact` | Row height and the gap between blocks. |

Every key is optional. A missing key takes its value from `LOOK_DEFAULT` in `js/look.js` (sage, calm, sheet, soft, roomy).
Unknown keys are refused, so a spec can never carry CSS or a colour per element. An app with no `look` keeps the plain
OneBase look. Builds older than this one ignore the key.

## Layout B

With a look, the root screen of an app is drawn as:

- **Header band** in the app colour: the date caption, the screen title, and the screen's one main action. The action
  is the first block, when that block is a primary `button`; it is moved into the header and not drawn twice.
- **Body:** the remaining blocks on the chosen surface.
- **The same in every app** (the renderer owns these): the floating pill nav, the amber agent button, the edge tab,
  type sizes and spacing steps.

Sub-screens (with a back button) keep the normal header and use the look's colours, surface, shape and density.

## How it is drawn

`js/look.js` turns the look into colours in OKLCH, converts them to sRGB hex and pushes every text colour lighter or
darker until it reads at WCAG AA (4.5:1) on each background it sits on. `tests/unit/look.test.mjs` checks every hue in
steps of 5 × every mood × light and dark mode. `app.js` (`applyLook`) puts the colours on `#app` as inline CSS
variables. They re-point the Ledger variables (`--paper`, `--surface`, `--ink`, `--accent`, …) and add `--look-*`. The
browser bar (theme-color) follows the header colour while the app is open. Home, My Data and the agent screens always
use the plain look.

**Dark mode:** with the phone in dark mode, Calm and Bold apps use a dark variant of the same hue (Bold keeps a
coloured header), and Dark apps are dark in both modes.

## Home tiles and the App look sheet

- **Home (M3):** installed apps are tiles in a two-column grid on a dark slab, with a dashed "New interface" slot and
  a footer showing the interface count and "On this device". An app with a valid look gets a soft tint of its hue;
  `tileColors(look, scheme)` in `js/look.js` returns `{ bg, ink, ink2 }`, each ink at AA on the tile. A Dark-mood app
  has a dark tile in both schemes. Apps without a look use neutral tile tokens (`--tile-bg`, `--tile-ink`,
  `--tile-ink2`, `--slab`). `.tile[data-id]` still opens the app.
- **App look sheet (M4):** opened from Drawer → App look. It holds:
  - Starter looks.
  - 12 hue swatches (`HUE_STEPS`, `swatchColor`) plus a 0–359 slider.
  - Mood, Surface, Shape and Density.
  - "Plain OneBase look", which removes `spec.look`.

  Changes preview live on the app behind the sheet: `effectiveLook()` returns the pending look while the sheet is open,
  and the slider re-colours without a re-render. Save runs `validateSpec` and `saveSpec` with the note "Changed the
  look", so it is a new version that history can undo. Cancel or Escape reverts. Tapping the scrim does nothing, so
  changes are never lost by accident. Save stores all five keys.

## Status (2026-12-10)

- **Built and tested, not merged**, on branch `claude/eager-mendel-xc3ns6`:
  - M1 and M2: `e07a5b0`.
  - M3: `b6953dc`.
  - M4: `73aca94`.

  Tests: `tests/unit/look.test.mjs` and `tests/e2e/look.spec.mjs` (5 e2e tests).
- The design mockups are in `docs/design/app-look/`.

## Still to come (story S2)

- **M4b:** Advanced colours by role (background, surface, accent, text) with contrast enforced. The hook is marked
  `// M4b: role overrides` in `lookSheet()`.
- **M5:** the agent picks a look at build time and handles look edits. The builder prompt changes, so new prompt
  hashes must be added to the server allowlist before merge.
- **M6:** screenshot tests and docs.
- **Release:** 0.10.0 (bump `js/version.js` and the `sw.js` CACHE together) on Shaz's merge.
- **Ongoing watch item:** check that apps feel different enough without a colour setting per element. If people ask
  for more control, add a role or a choice, never per-element colour.
