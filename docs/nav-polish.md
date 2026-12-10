# Nav polish + living agent button (Shaz, 2026-12-10). Goes in the release after 0.11.0, with the unified agent.

## 1. The floating nav stands out (pill + agent button)
- Stronger edge: border from --glass-border raised (ink ~18% light, ~22% dark).
- Two-layer shadow: a tight contact shadow plus a soft lift, e.g. `0 1px 2px rgb(0 0 0 / .10), 0 8px 24px rgb(0 0 0 / .16)`;
  dark mode deeper shadow plus a 1px inner top highlight (`inset 0 1px 0 rgb(255 255 255 / .08)`) so the edge reads on black.
- Keep the Reduce glass, reduced transparency and more-contrast variants working (they already have solid fallbacks).
- Check on a light app, a dark app (look mood dark) and plain Home, light and dark system theme.

## 2. Agent button: alive at rest
- Filled with an accent gradient (not glass), white icon, soft glow ring, so it is clearly the "power" button.
  Icon contrast on the fill at least 3:1 (graphic) in light and dark.
- Idle particles: 5-6 tiny dots drifting out from the button and fading, slow (3-5 s loops, staggered), low opacity.
  CSS transforms/opacity only (compositor, no layout), paused when the page is hidden or the keyboard is up (nav is hidden then).
- prefers-reduced-motion: no particles, no idle animation.

## 3. Press: Duolingo-style "power" feel
- Chunky button with a bottom "lip" (darker shade under it). On pointer down: squash (scale ~0.92, moves down 2-3 px, lip
  disappears). On release: springy overshoot (≈1.08 then 1.0, ~350 ms, cubic-bezier(.34,1.56,.64,1)), a ring pulse and a
  quick radial burst of particles. The chat sheet opens within ~150 ms of release; the animation never delays it more.
- Haptics, best effort:
  - Android/Chrome: `navigator.vibrate(10)` on press, `navigator.vibrate([8, 30, 18])` on release ("power").
  - iOS Safari has no Vibration API. Progressive enhancement: iOS 18+ plays a light system haptic when an
    `<input type="checkbox" switch>` is toggled by a user gesture; toggle a hidden one via its label in the same tap.
    Feature-detect; never throw; nothing breaks without it.
  - No haptics under reduced motion? Keep one light tap (haptics are not motion), but no "power" pattern.
- Reduced motion: no squash/overshoot/burst; a simple opacity press state.

## Tests
- e2e: button visible with idle particles running; reduced-motion emulation turns them off (computed animation-name none);
  click still opens the chat; a stubbed `navigator.vibrate` is called on press and release; the nav has the new shadow.
- Screenshots (light/dark, plain/look) to scratchpad for review.

## 0.12.1: context colour, energy beam, light seam (Shaz, 2026-12-10)
Supersedes the violet gradient and white icon above.

### Button colour (`js/fab-colors.js`)
- `fabColors(look, theme)` is pure and returns `{ a, b, lip, glow, tint, icon }`. `applyLook()` in js/app.js writes them as
  `--fab-a`, `--fab-b`, `--fab-lip`, `--fab-glow`, `--fab-tint`, `--fab-icon` on `#app` together with the look's own
  variables, once per render. Nothing runs per frame.
- **Home** (and any app without a look) is amber, from styles.css: `#F5B83D` to `#E8952B`, lip `#b86f12`,
  glow `rgba(232,149,43,.4)`. The icon on it is the dark ink `#1B1A17`: white on amber is only about 1.8:1.
  On light Home the fill itself is under 3:1 against the paper; the lip (`#b86f12`, 3.5:1) carries the edge. This is
  the colour Shaz approved, so the 3:1 rule below is applied to app colours only.
- **Inside an app** the button takes the opposite of the app's accent: the accent's OKLCH hue plus 180 degrees, chroma
  0.17. The lightness starts near the middle and moves (darker on light backgrounds, lighter on dark ones) until both
  gradient stops are at least 3:1 against the app's paper and surface, and white or dark ink is at least 3:1 on both
  stops (whichever is higher wins). In practice light apps get a mid-tone button with a dark icon.
- On light backgrounds a yellow dark enough for 3:1 turns olive or mustard, so complements between 75 and 118 degrees
  lean to golden orange (72) or leaf green (128).
- An accent with OKLCH chroma under 0.035 (grey or near-colourless) falls back to amber. Today every look has a hue, so
  this guards explicit colours (`fabColors({ accent, bg }, theme)`), for example future role overrides.

### Energy beam
- One span, `.fab-ring` (aria-hidden, in `FAB_DECOR`), 10px outside the button. Its `::before` is a conic gradient with
  two comets of light (a tail in `--fab-b` brightening through `--fab-a` to `--fab-tint`) that turns once every 3.6 s
  (transform); the span pulses softly every 2.8 s (opacity) and is masked to a 4px ring. The span is round with
  `overflow: hidden`, so the turning square never widens the page.
- Pauses with `html[data-fab-pause]` and while an input has focus, like the particles. Reduced motion: a still ring at
  half opacity. Forced colours: no ring.

### Drawer seam ("version B")
- Replaces the grip tab. Same button (`.edge-tab`, `data-act="drawer"`, "OneBase menu"), now an invisible 44 x 64 hit
  area on the right edge. Inside it `.edge-seam` draws a 14 x 52 radial halo pooling at the edge and a 3 x 28 line in
  `--fab-b` with an 8px `--fab-a` glow, so it always matches the agent button on that screen.
- Keyboard focus shows an inset ring. It still slides out once (`seam-out`, transform only) the first time an app is
  opened, and the edge swipe still opens the drawer. Reduced motion: no slide.

### Tests
- Unit: tests/unit/fab-colors.test.mjs (amber, six hues, contrast for every 5 degrees in each mood, light and dark,
  grey fallback, CSS defaults equal `FAB_AMBER`).
- e2e: tests/e2e/agent-button.spec.mjs (amber through computed variables, two apps with opposite hues and back to
  amber, ring animates and pauses, reduced motion, seam colour, size, hit area, tap, keyboard and name, slide-out once).

