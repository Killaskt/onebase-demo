// The agent button's colour (0.12.1). Pure: no DOM. app.js turns the result into CSS variables on #app when the screen
// changes (--fab-a, --fab-b, --fab-lip, --fab-glow, --fab-tint, --fab-icon); nothing here runs per frame.
//   Home (no look):   amber, the colours Shaz approved.
//   Inside an app:    the opposite of the app's accent colour, kept vivid: a fixed search over 7 hues (the complement
//                     and +-10/20/30 degrees) and 6 lightness steps at the highest in-gamut chroma picks the most vivid
//                     candidate whose stops reach 3:1 against the app's backgrounds and whose icon (white or dark)
//                     reaches 3:1 on both stops; ties go to the hue nearest the complement. If none qualifies, the most
//                     vivid fill at the complement is kept and the lip carries the 3:1 edge (as on Home's amber).
//                     Complements in the yellow-green band (purple and violet apps) also try +40/50/60 degrees and
//                     prefer rich greens to olive or lime; in dark mode no stop is lighter than L 0.80 (never neon).
//   The icon is white whenever white reaches 3:1 on both stops, otherwise the dark ink.
//   Grey or near-colourless accents fall back to amber. Results are memoised per input.
// The drawer seam (styles.css, .edge-seam) reads the same variables, so it always matches the button.
import { lookTokens, normalizeLook, oklch, contrast } from './look.js';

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

// ---------- the search (fixed size: constant work per call) ----------
// Hues tried around the true complement, and the lightness steps tried for each (the deeper gradient stop; the lighter
// stop sits 0.06 above it). Every candidate takes the highest chroma that fits sRGB at its lightness and hue (look.js's
// oklch() clamps chroma with a fixed 20-step bisection), capped at C_MAX so nothing turns neon.
export const FAB_HUE_OFFSETS = Object.freeze([0, -10, 10, -20, 20, -30, 30]);
export const FAB_L_STEPS = Object.freeze({
  // In preference order: when two candidates tie on chroma, the earlier step wins (the brightest fill that still stands
  // out on a pale page; the calmest fill that stands out on a dark one).
  light: Object.freeze([0.68, 0.64, 0.6, 0.56, 0.52, 0.48]),
  dark: Object.freeze([0.62, 0.66, 0.7, 0.74, 0.78, 0.82]),
});
export const FAB_CANDIDATES = FAB_HUE_OFFSETS.length * FAB_L_STEPS.light.length; // 42, the same for every call
// The yellow-green band: complements here (purple and violet apps) turn olive when dark enough for a pale page and lime
// when light enough for a dark one. Their window also reaches toward green and teal, and they prefer RICH hues.
export const FAB_BAND = Object.freeze([90, 145]); // complement OKLCH hue, inclusive ("roughly 95-140", with a little margin)
export const FAB_BAND_EXTRA = Object.freeze([40, 50, 60]);
export const FAB_BAND_CANDIDATES = (FAB_HUE_OFFSETS.length + FAB_BAND_EXTRA.length) * FAB_L_STEPS.light.length; // 60
const RICH = [150, 200]; // greens, emeralds and teals: stay rich when dark, soft (mint, emerald) when light
export const FAB_DARK_L_CAP = 0.8; // dark mode: no stop lighter than this (with C_MAX, nothing glows neon)
const LIP_STEPS = Object.freeze([0.17, 0.25, 0.33, 0.41]); // how far the lip sits under the fill, tried in order
const C_MAX = 0.2; // vivid, not neon
const STOP_LIFT = 0.06;
const TIE = 0.002; // chroma within this counts as a tie; the hue nearer the complement wins

const chroma = (hex) => hexToOklch(hex)[1];
let work = 0; // candidates scored by the last uncached call (for tests: FAB_CANDIDATES, or FAB_BAND_CANDIDATES in the band)
export const fabSearchWork = () => work;

function candidate(L, h, bg, dark) {
  work++;
  const La = Math.min(0.97, L + STOP_LIFT);
  const a = oklch(La, C_MAX, h - 4);
  const b = oklch(L, C_MAX, h + 4);
  const whiteC = minC(FAB_ICON_LIGHT, [a, b]);
  const darkC = minC(FAB_ICON_DARK, [a, b]);
  return {
    L, h, a, b,
    vivid: Math.min(chroma(a), chroma(b)),
    fits: minC(a, bg) >= MIN_CONTRAST && minC(b, bg) >= MIN_CONTRAST,
    capped: dark && La > FAB_DARK_L_CAP + 1e-9, // too light for a dark page: neon
    iconOk: Math.max(whiteC, darkC) >= MIN_CONTRAST,
    // White whenever it reads (3:1 on both stops); the dark ink only where white does not.
    icon: whiteC >= MIN_CONTRAST ? FAB_ICON_LIGHT : FAB_ICON_DARK,
  };
}

function search(ctx) {
  work = 0;
  const [, , accentH] = hexToOklch(ctx.accent);
  const comp = (accentH + 180) % 360;
  const steps = FAB_L_STEPS[ctx.dark ? 'dark' : 'light'];
  const band = comp >= FAB_BAND[0] && comp <= FAB_BAND[1];
  const offsets = band ? [...FAB_HUE_OFFSETS, ...FAB_BAND_EXTRA] : FAB_HUE_OFFSETS;
  const better = (c, cur) => !cur || c.vivid > cur.vivid + TIE || (Math.abs(c.vivid - cur.vivid) <= TIE && c.off < cur.off);
  let best = null; // the most vivid candidate that meets every rule
  let bestRich = null; // the same, among rich greens and teals (band only)
  let atComp = null; // the most vivid candidate at the true complement whose icon reads (the fallback)
  for (const off of offsets) {
    for (const L of steps) {
      const h = (comp + off + 360) % 360;
      const c = candidate(L, h, ctx.bg, ctx.dark);
      c.off = Math.abs(off);
      if (c.capped) continue;
      if (off === 0 && c.iconOk && (!atComp || c.vivid > atComp.vivid)) atComp = c;
      if (!c.fits || !c.iconOk) continue;
      if (better(c, best)) best = c;
      if (band && h >= RICH[0] && h <= RICH[1] && better(c, bestRich)) bestRich = c;
    }
  }
  // Band: an olive or lime never wins while a rich green or teal passes.
  if (bestRich) best = bestRich;
  const pick = best || atComp;
  if (!pick) return null;
  // The lip: normally 0.17 under the fill. When no fill reaches 3:1 on the background (the fallback), the lip and edge
  // carry the boundary, like Home's amber, so the first lip step that reaches 3:1 is used.
  let lip = oklch(Math.max(0.12, pick.L - LIP_STEPS[0]), C_MAX * 0.9, pick.h + 4);
  if (!best) {
    for (const d of LIP_STEPS) {
      lip = oklch(Math.max(0.12, pick.L - d), C_MAX * 0.9, pick.h + 4);
      if (minC(lip, ctx.bg) >= MIN_CONTRAST) break;
    }
  }
  return Object.freeze({
    a: pick.a, b: pick.b, lip,
    glow: rgba(pick.b, 0.4),
    tint: oklch(Math.min(0.96, pick.L + 0.22), 0.6 * chroma(pick.a), pick.h - 4),
    icon: pick.icon,
    hue: Math.round(pick.h) % 360,
    comp: Math.round(comp) % 360,
    fallback: !best,
    amber: false,
  });
}

// Results are remembered per input, so a re-render of the same screen costs one Map lookup. Small and bounded.
const cache = new Map();
const CACHE_MAX = 64;
function cacheKey(look, theme) {
  if (!look || typeof look !== 'object') return null;
  if (typeof look.accent === 'string') return `c|${look.accent}|${(look.bg || []).join(',')}|${look.scheme || ''}|${theme}`;
  const k = normalizeLook(look);
  return k ? `l|${k.hue}|${k.mood}|${theme}` : null;
}

// { a, b, lip, glow, tint, icon, hue, comp, fallback, amber } for one screen. theme: 'light' | 'dark' (the resolved
// OneBase theme). Call it when the screen or the look changes, never per frame.
export function fabColors(look, theme = 'light') {
  const key = cacheKey(look, theme === 'dark' ? 'dark' : 'light');
  if (!key) return FAB_AMBER;
  if (cache.has(key)) return cache.get(key);
  const ctx = context(look, theme);
  let out = FAB_AMBER;
  if (ctx && hexToOklch(ctx.accent)[1] >= GREY_CHROMA) out = search(ctx) || FAB_AMBER;
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, out);
  return out;
}

// The CSS variables for one screen, as a style-attribute fragment ("--fab-a:#...;...").
export function fabStyle(c) {
  return `--fab-a:${c.a};--fab-b:${c.b};--fab-lip:${c.lip};--fab-glow:${c.glow};--fab-tint:${c.tint};--fab-icon:${c.icon}`;
}
