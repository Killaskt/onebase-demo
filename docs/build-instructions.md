# Build instructions (what every built app must do, and what each model may use)

Status: agreed with Shaz on 2026-12-11; built in 0.18.0 (see "Next PR" in `docs/toolkit-v2-implementation.md`).
Mirrored in Notion ("Build instructions"). This file is the source of truth; keep both in step.

The builder chooses the look. These rules fix what the person gets, not how it looks. They come from standard mobile
UX practice (Apple Human Interface Guidelines, Material Design, Nielsen's usability heuristics).

## 1. Every app must

| # | Requirement | Principle | Checked by |
|---|---|---|---|
| 1 | **Answer first.** The home screen answers the person's main question at a glance, from their own data. | Glanceability | Eval (judge) |
| 2 | **One main action, one tap from home.** It is obvious and within thumb reach. | Primary action | Lint |
| 3 | **Full loop for everything it stores.** Every kind of entry can be added, seen, fixed and deleted in the app. | User control | Lint |
| 4 | **Never lost.** Every screen is reachable and has a way back. With two or more destinations, navigation is always visible. | Clear navigation | Lint |
| 5 | **Every action confirms, and mistakes can be undone.** | Feedback, error recovery | Renderer (built in) |
| 6 | **A useful first open.** With no data, each part says what to do and offers the main action. | Empty states | Lint + eval |
| 7 | **Fast entry.** The fewest fields, with sensible defaults (today's date, last value, the usual choice). | Minimal input | Lint + builder defaults |
| 8 | **Readable on a phone.** Key text is never cut off, nothing scrolls sideways, every button is finger-sized. | Legibility, touch targets | Renderer + e2e |
| 9 | **Numbers you can trust.** Every figure has a unit and a period, and matches the data. | Accuracy | Validator + eval |
| 10 | **Honest about limits.** It says what it can't do yet. | Honesty | Builder (gaps) |
| 11 | **Say each thing once, do each thing one way.** No repeated figures; one way to add each kind of entry. | Consistency, minimalism | Lint |
| 12 | **What matters fits on the first screen.** Home is neither half empty nor many screens long; what needs attention comes first. | Visual hierarchy | Lint + eval |

How they are enforced:
- **Builder instructions** state these as the rules for every app and leave the look free.
- **Lint** checks what it can on the spec before the person sees the app; a failure goes back to the builder for repair.
- **Eval** scores each app pass or fail per requirement, with realistic data, on every screen.

## 2. Toolkit by model

| Model | May use | Why |
|---|---|---|
| Haiku | Prebuilt components and the original blocks | Fewest ways to go wrong; shorter, cheaper instructions |
| Sonnet | Prebuilt first, plus simple base pieces to fill gaps | It handles simple pieces well; whole screens hand-assembled from pieces were its weak point |
| Opus | Everything, including the data-shaped base pieces | Most likely to compose them well |

The pieces:
- **Original blocks:** form, stats, chart, list, note, button, filter.
- **Prebuilt components:** stat_tiles, hero_number, quick_add, habit_grid, ring_set, week_planner, month_calendar,
  kanban, goal_chart, detail_header, timeline, top_bars.
- **Simple base pieces:** stack, row, grid, section, scroller; text, number, badge, icon, ring, divider, spacer.
- **Advanced base pieces:** pager, insight, matrix, board, calendar, heatmap, sparkline, backlinks.

| Pieces | Haiku | Sonnet | Opus |
|---|---|---|---|
| Original blocks | yes | yes | yes |
| Prebuilt components | yes | yes | yes |
| Simple base pieces | no | yes | yes |
| Advanced base pieces | no | no | yes |

Every model reads the same requirements. Each model gets instructions for its own pieces only, and the validator
refuses pieces outside the model's tier (sent back for repair). Apps built by a higher tier still open for everyone:
the renderer draws every piece.

## 3. Abilities to add

From the builder's own "couldn't do" notes and the review of real builds. General, in rough order of need.

| Ability | Before the native app? | Size |
|---|---|---|
| Lists the person can grow inside the app (new categories, new items to track) | Yes | Small |
| Time-since values ("N days ago") and filters on comparisons | Yes | Small ("N days ago" built in 0.18.0 stage 1: `days_since`) |
| Repeating entries (made when the app opens and one is due) | Yes | Small–medium |
| Lists made from other data (one table built from another) | Yes | Medium |
| Logging into another app's data from a summary screen | Yes | Medium |
| Templates with preset values, and copying a past entry as a template | Yes | Medium |
| Photos stored on the device | Yes | Medium–large |
| "Add to calendar" for due dates (the phone's calendar alerts) | Yes | Small |
| Reminders and notifications | Better after native | Large |
| Connectors (health, bank, calendar data pulled in) | After native or via server actions | Large |

## 4. How we write the builder's instructions

From Anthropic's current prompting guidance and what went wrong in 0.17.0.

- **No contradictions.** When two lines disagree, the model picks one, and not always the intended one. In 0.17.0
  "home's primary button sits in the coloured header" sat next to "use a compact header for tools"; the model
  followed the second.
- **Examples are the strongest signal.** The model copies their shape, length and look. Use several deliberately
  varied examples, label them as illustrations, and make sure each one meets every requirement. Pick the most relevant
  ones per request.
- **Length isn't the main risk; stale or conflicting rules are.** Our instructions are about 6–8k tokens, far below
  where length alone hurts. Still: one fact in one place, nothing the model already knows, the most important rules
  stated plainly near the top.
- **Plain statements, not shouting.** Avoid stacks of MUST / NEVER / CRITICAL; they make the model cautious and
  hedging. Say what to do and why.
- **Checks in code beat more prose.** Rules a checker can verify (lint, validator) should be checked and sent back for
  repair, not repeated in the prompt.
- **Stable first, changing last.** The fixed instructions come first so they can be cached; things that change per
  request (today's date, the person's data, the picked examples) go in the request, never in the fixed part.
- **Measure with real tasks, more than once.** The same prompt can give a good app one time and a weak one the next.
  Judge changes on the eval prompts with realistic data, ideally 2–3 runs each, and treat differences smaller than
  that spread as no result.
- **Every instruction change** gets a new prompt hash, added to the server allow-list before the app ships.
