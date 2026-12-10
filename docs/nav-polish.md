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
