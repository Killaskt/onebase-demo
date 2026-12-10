// The agent button's colour (0.12.1). Pure: no DOM. app.js turns the result into CSS variables on #app when the screen
// changes (--fab-a, --fab-b, --fab-lip, --fab-glow, --fab-tint, --fab-icon); nothing here runs per frame.
//   Home (no look):   amber, the colours Shaz approved.
//   Inside an app:    the opposite of the app's accent colour (its complementary hue), tuned until both gradient stops
//                     reach 3:1 against the app's backgrounds and the icon (white or dark) reaches 3:1 on both stops.
//   Grey or near-colourless accents fall back to amber.
// The drawer seam (styles.css, .edge-seam) reads the same variables, so it always matches the button.
import { lookTokens, oklch, contrast } from './look.js';

export const FAB_ICON_LIGHT = '#FFFFFF';
export const FAB_ICON_DARK = '#1B1A17'; // the OneBase ink
export const MIN_CONTRAST = 3; // WCAG 1.4.11 (graphics and UI components)
export const GREY_CHROMA = 0.035; // OKLCH chroma under this reads as grey: no hue worth opposing

// Shaz's amber (2026-12-10). The icon on it is dark (white on #F5B83D is only 1.8:1).
export const FAB_AMBER = Object.freeze({
  a: '#F5B83D', b: '#E8952B', lip: '#b86f12', glow: 'rgba(232,149,43,.4)', tint: '#FFE2A0', icon: FAB_ICON_DARK, hue: null, amber: true,
});

// ---------- colour maths (the inverse of look.js's oklch) ----------
const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export function hexToOklch(hex) {
  const n = parseInt(String(hex).slice(1, 7), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  const H = C < 1e-6 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return [L, C, H];
}
const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
const minC = (x, list) => Math.min(...list.map((y) => contrast(x, y)));

// The colours an app's button is measured against: its accent and its backgrounds (paper and surface, where the button
// floats). `look` is a spec look ({ hue, mood, ... }), or explicit colours { accent, bg: [hex...], scheme }.
function context(look, theme) {
  if (!look || typeof look !== 'object') return null;
  if (typeof look.accent === 'string' && /^#[0-9a-f]{6}$/i.test(look.accent)) {
    const bg = Array.isArray(look.bg) && look.bg.length ? look.bg : [theme === 'dark' ? '#1C1A16' : '#F4F2EC'];
    return { accent: look.accent, bg, dark: (look.scheme || theme) === 'dark' };
  }
  const t = lookTokens(look, theme === 'dark' ? 'dark' : 'light');
  if (!t) return null;
  return { accent: t.accent, bg: [t.paper, t.surface], dark: t.scheme === 'dark' };
}

// { a, b, lip, glow, tint, icon, hue, amber } for one screen. theme: 'light' | 'dark' (the resolved OneBase theme).
export function fabColors(look, theme = 'light') {
  const ctx = context(look, theme);
  if (!ctx) return FAB_AMBER;
  const [, accentC, accentH] = hexToOklch(ctx.accent);
  if (accentC < GREY_CHROMA) return FAB_AMBER;
  let h = (accentH + 180) % 360;
  // On light backgrounds a yellow dark enough for 3:1 turns olive or mustard, so that band leans to the nearer of
  // golden orange or leaf green (still across the wheel from the accent, still reads as its opposite).
  if (!ctx.dark && h > 75 && h < 118) h = h <= 100 ? 72 : 128;
  const C = 0.17;
  // Light backgrounds: start bright and darken; dark backgrounds: start mid and lighten. The first lightness where both
  // stops clear 3:1 on every background and one of the two icons clears 3:1 on both stops wins.
  const step = ctx.dark ? 0.01 : -0.01;
  for (let L = ctx.dark ? 0.66 : 0.7, i = 0; i < 60; i++, L += step) {
    const a = oklch(Math.min(0.97, L + 0.06), C, h - 6);
    const b = oklch(L, C, h + 6);
    if (minC(a, ctx.bg) < MIN_CONTRAST || minC(b, ctx.bg) < MIN_CONTRAST) continue;
    const white = minC(FAB_ICON_LIGHT, [a, b]);
    const dark = minC(FAB_ICON_DARK, [a, b]);
    if (Math.max(white, dark) < MIN_CONTRAST) continue;
    return {
      a, b,
      lip: oklch(Math.max(0.12, L - 0.17), C * 0.9, h + 6),
      glow: rgba(b, 0.4),
      tint: oklch(Math.min(0.96, L + 0.22), C * 0.6, h - 6),
      icon: white >= dark ? FAB_ICON_LIGHT : FAB_ICON_DARK,
      hue: Math.round(h),
      amber: false,
    };
  }
  return FAB_AMBER; // no lightness works (not reachable with real looks): the approved amber
}

// The CSS variables for one screen, as a style-attribute fragment ("--fab-a:#...;...").
export function fabStyle(c) {
  return `--fab-a:${c.a};--fab-b:${c.b};--fab-lip:${c.lip};--fab-glow:${c.glow};--fab-tint:${c.tint};--fab-icon:${c.icon}`;
}
