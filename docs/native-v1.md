# Native v1: your Fitness and Money data in without typing

Status: **approved by Shaz 2026-12-12** (grill-me, 10 rounds). Not started. First build is the native spike (N1).

- Requirements page (Notion): "Core use cases & getting data in: grill-me (Dec 12)" `434416da-20ab-8118-8553-c73c8c833c9a`
- Story (Notion): "Story: iPhone v1, your Fitness and Money data in without typing" `434416da-20ab-8191-a292-f6d70d7bd8f3`

## Why

People won't hand-type their lives into an app. They want the data they already have (Apple Health, bank exports,
receipts) to show up on its own, and a tool shaped the way they want around it. The builder is not the hook; the
data is.

## The promise

> Bring the data your apps already have and get the tool you actually want. It keeps up to date.

## Decisions (all Shaz, 2026-12-12)

| # | Area | Decision |
|---|---|---|
| D1 | Use cases | Fitness and Money first. Other areas still work but aren't marketed or tuned for. |
| D2 | Core promise | "Data you have, app you want" (above). |
| D3 | Staying fresh | Native app sooner. Fitness stays fresh through Apple Health. Money stays fresh through re-import plus receipt photos. Bank feeds and Strava: paid and later. |
| D4 | Platform | iPhone first ($99/year Apple developer account, App Store review). Android (Health Connect) after the success bar is met. |
| D5 | First run | Goal, then data, then app: pick Fitness or Money, bring data, land in a ready-made app. No AI cost on day one. |
| D6 | Chat | Logging yes, reading asks. Free chat can add entries using only the message and the table's column names, never existing rows, and shows Undo. Questions about your data send rows only after a consent tap that shows what is sent. |
| D7 | Validation | Build native, then test. No web concierge test first. |
| D8 | Native v1 scope | Wrap today's app; Apple Health; share sheet; one widget. Estimate 3-5 weeks. |
| D9 | Success bar | 5 Fitness or Money testers on TestFlight. Green: 3+ open it on their own in week 2 and each has data that came in without typing. 1 or fewer: stop and rethink before building more. |
| D10 | Web app meanwhile | Frozen to fixes only, plus the D6 chat change. The native shell reuses the same code. |
| D11 | The builder | Stays fully in the app and keeps improving (long-term goal). The first screen and App Store page lead with your data, not "build any app". |
| D12 | Paid plan contents | Paid = about 5x the free AI (Sonnet builds and edits) plus end-to-end encrypted backup and sync across devices; Strava and bank feeds join paid when built. Data and apps are never paywalled: always open, export and use them free. |
| D13 | Price | $4.99/month or $39/year through Apple in-app purchase (15% small-business rate). Testers get everything free; charging starts at App Store launch. Ask the 5 testers at week 2 whether they'd pay this. |
| D14 | Cloud stance | Private by design, not "never touches a server". Free: OneBase copies the database to the person's own iCloud Drive (daily and after big imports) and restores it in-app; no OneBase server. Free, always: export the whole database or any table (CSV) and save it anywhere (Files, AirDrop, email), and restore from that file. Paid: end-to-end encrypted sync on our server: encrypted on the phone, we store only data we can't read; works later for web and Android. |
| D15 | Recovery | Recovery key, we can't recover. A new device unlocks from any signed-in device, or with a recovery key shown once (saved to a password manager or Keychain). Lose every device and the key and the data is gone; setup says so plainly. |

## Requirements

Each requirement has a "done when". IDs match the Notion tickets.

### N1. Native spike: Expo vs Capacitor, read Apple Health (first build, 1-2 days)
- Wrap the current PWA (same `index.html`, `js/`, sql.js) in Capacitor and in Expo (WebView).
- Read workouts, steps and weight from HealthKit and write them into a sql.js table.
- **Done when:** both run on a real iPhone; a written pick (one shell) with reasons covering: code reuse, HealthKit
  plugin quality, share extension and widget support, offline storage persistence, build/review effort. The pick and
  findings go into this doc.
- **Needs:** Shaz's Mac with Xcode and the Apple developer account (a cloud session can't run iOS builds).

### N2. Apple Health import
- Workouts (type, start, duration, distance, energy), daily steps, body weight.
- Permission asked per data type with a plain reason; a denied type is skipped, never retried in a loop.
- New samples pulled when the app opens (and in the background where iOS allows). Each row keeps a stable source id
  (the HealthKit sample UUID) so repeat pulls never duplicate.
- Health data never leaves the device; no AI call sees it unless the person asks (D6).
- **Done when:** a tester with existing Health history sees it in a ready-made Fitness app within a minute of
  granting access, and a second open adds only new samples.

### N3. Share sheet: bank CSVs and receipt photos
- OneBase appears in the iOS share sheet for CSV/TSV files and images.
- Files go through the existing import flow (`js/import*.js`, `docs/import.md`): mapping, preview, Undo.
- Receipt photos use the existing photo path (free AI, photo prompt hash already allow-listed).
- Re-importing the same bank export does not duplicate rows (source id or row fingerprint).
- **Done when:** sharing a bank CSV from Files and a receipt from Photos each lands rows in the Money app with Undo.

### N4. One home-screen widget
- Shows one figure from an app the person picks (e.g. this week's runs, this month's spend).
- Reads from the on-device database; no network.
- **Done when:** the widget updates after new data comes in (Health pull or import), at the latest on the next
  app open.

### N5. First run: goal, then data, then app
- Screen 1: "What do you want to keep track of?" Fitness or Money (other: goes to today's Home).
- Screen 2: bring data. Fitness: connect Apple Health. Money: share or pick a bank CSV, or snap a receipt.
  Each has "Skip for now".
- Screen 3: a ready-made app (no AI call) bound to the imported table.
- Lead copy: "Bring your data, get the tool you want." The builder is reachable but isn't the first screen (D11).
- **Done when:** a new install reaches a working app with their own data in 3 screens, with zero AI spend.

### N6. Chat logging and consent to read (allowed into the frozen web app)
- Free chat (Haiku) gets the message plus table and column names only. It may add a row; the row shows inline with
  Undo.
- If the question needs existing rows ("how much did I spend on food?"), show a consent card listing the table,
  columns and row count that would be sent. Nothing is sent without the tap. Own-key behaviour unchanged.
- Changes the chat system prompt: allow-list the new hash on the server (and in
  `supabase/allowed-prompt-hashes.json`) **before** the app ships; keep old hashes.
- **Done when:** "ran 5k in 28 min" adds a row with Undo and no row values sent; a data question shows the consent
  card first. Unit and e2e tests cover both, with no live model calls.

### N7. Free iCloud Drive backup (in v1, so testers' data is safe)
- The database lives in the app's own files (not WebView storage), so Apple's device backup also covers it.
- OneBase copies it to the person's iCloud Drive once a day and after big imports; keeps the last 7 copies.
- Restore from inside the app: on a new phone, after a reinstall, or "go back to yesterday" (confirm first, safety
  copy of the current database first, never an automatic wipe).
- **Export to save your data (free, always):** My Base's Back up (the whole database file) and Export CSV (per
  table) already exist on the web (`docs/my-base.md`). On iPhone they open the iOS share sheet, so people can save to
  Files, AirDrop it, or email it to themselves. Restore takes that file back (same confirm and safety copy).
- **Done when:** delete and reinstall the app, restore from iCloud, and every table and app is back; and an exported
  backup file saved to Files restores the same way.

### Later (after TestFlight, not in v1)
- **P1. Paid plan** (D12, D13): in-app purchase, a larger AI allowance on the server (the plan UI still shows only
  "% used" and the refill date), restore purchases.
- **P2. End-to-end encrypted sync** (D14, D15): encrypt on the device, store only ciphertext on our server, recovery
  key flow, sync between devices. Needs a design doc before building.

### Q1. Recruit 5 testers (owner: Shaz)
- 5 people who track fitness or money today. Needed by the time the TestFlight build is ready.

## Order of work
1. N1 spike (blocks N2-N4). N6 can run in parallel on the web app.
2. N2 Health import and N5 first run (the Fitness path end to end).
3. N3 share sheet (the Money path).
4. N4 widget and N7 iCloud backup.
5. TestFlight to the 5 testers (Q1), measure against D9 at week 2.

## Not in v1
- Bank feeds (Plaid and similar), Strava, Google Sheets, other connectors (D3).
- Android / Health Connect (D4).
- New web features while native is built (D10). Swipe gestures are paused.
- A "build any app" headline (D11). The builder itself stays.

## Risks
- Weeks of build before real-user signal (accepted in D7). The D9 bar is the check.
- App Store review of a web-wrapped app: it must feel native (Health, share sheet, widget help here).
- HealthKit and widgets need native code next to the web app; N1 decides how much.
- iOS may clear WebView storage; N1 must confirm the database survives (or store it in the app container).
