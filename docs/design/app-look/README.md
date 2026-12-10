# App look design sources (S2)

These are the design mockups behind story S2. They are static HTML at 390×844 and use the repo's fonts by absolute
path, so they render as-is in this container. They are references to read, not code to ship.

| File | What it is |
| --- | --- |
| `01-home.html`, `02-home-dark.html` (`png/`) | Home as Modules tiles on a slab, in light and dark (ticket M3) |
| `03b-module-sheet.html` (`png/03b-module-sheet.png`) | Layout B inside an app: a coloured header with the one action, and one sheet below it (chosen 2026-12-10) |
| `png/compare-inside-app.png` | Layout A vs B. Shaz picked B. |
| `look-gen.cjs` | Draws three apps from the five choices (Lift Log, Daily Notes, Money); the first version of the token rules now in `js/look.js` |
| `look-render.cjs` | Renders those three to `png/looks-compare.png` |
| `modules.css` | Shared mockup styles |

Rules agreed with Shaz are in `docs/app-look.md` and on the Notion Modules design page: use cards only on Home and for
the one actionable thing; five choices, not a colour per element; the renderer owns the shared parts.
