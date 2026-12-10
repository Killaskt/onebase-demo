// App look (S2, M1): five closed choices in spec.look turn into the CSS variables one app is drawn with.
//   spec.look = { hue: 0-359, mood: 'calm'|'bold'|'dark', surface: 'sheet'|'cards'|'flat', shape: 'soft'|'sharp', density: 'roomy'|'compact' }
// Every colour is derived here from the hue and mood (OKLCH, converted to sRGB hex), and every text colour is pushed
// lighter or darker until it reads at WCAG AA (4.5:1) on the backgrounds it sits on, so no choice can make an app
// unreadable. The look is data, never CSS: nothing from a spec reaches a stylesheet except these computed values.
// An app without a look keeps the plain OneBase look (nothing here runs for it).
// Dark mode (decided 2026-12-10): with the phone in dark mode, Calm and Bold apps use a dark variant of the same hue
// (Bold keeps a coloured header); Dark apps are dark always.

export const LOOK_MOODS = ['calm', 'bold', 'dark'];
export const LOOK_SURFACES = ['sheet', 'cards', 'flat'];
export const LOOK_SHAPES = ['soft', 'sharp'];
export const LOOK_DENSITIES = ['roomy', 'compact'];
export const LOOK_KEYS = ['hue', 'mood', 'surface', 'shape', 'density'];
export const LOOK_DEFAULT = Object.freeze({ hue: 150, mood: 'calm', surface: 'sheet', shape: 'soft', density: 'roomy' });
export const AA = 4.5;

// Starter looks the agent may start from (examples, not the system). Names are for people; the spec stores the five values.
export const STARTER_LOOKS = Object.freeze({
  sage: { hue: 150, mood: 'calm', surface: 'sheet', shape: 'soft', density: 'roomy' },
  sand: { hue: 75, mood: 'calm', surface: 'flat', shape: 'soft', density: 'roomy' },
  sky: { hue: 240, mood: 'bold', surface: 'sheet', shape: 'soft', density: 'compact' },
  lilac: { hue: 300, mood: 'calm', surface: 'cards', shape: 'soft', density: 'roomy' },
  clay: { hue: 35, mood: 'bold', surface: 'sheet', shape: 'sharp', density: 'compact' },
  night: { hue: 190, mood: 'dark', surface: 'cards', shape: 'soft', density: 'compact' },
});

// Problems with a look, as messages for validateSpec. [] when it is fine. null/undefined is fine (no look).
export function validateLook(look) {
  if (look == null) return [];
  if (typeof look !== 'object' || Array.isArray(look)) return ['look must be an object with hue, mood, surface, shape and density.'];
  const errs = [];
  const extra = Object.keys(look).filter((k) => !LOOK_KEYS.includes(k));
  if (extra.length) errs.push(`look: unknown key${extra.length > 1 ? 's' : ''} ${extra.map((k) => `"${k}"`).join(', ')}.`);
  if (look.hue !== undefined && !(Number.isInteger(look.hue) && look.hue >= 0 && look.hue <= 359)) errs.push('look.hue must be a whole number from 0 to 359.');
  const one = (k, list) => { if (look[k] !== undefined && !list.includes(look[k])) errs.push(`look.${k} must be ${list.map((x) => `"${x}"`).join(', ').replace(/, ([^,]*)$/, ' or $1')}.`); };
  one('mood', LOOK_MOODS); one('surface', LOOK_SURFACES); one('shape', LOOK_SHAPES); one('density', LOOK_DENSITIES);
  return errs;
}

// A complete look: missing parts filled from the default. null when there is no usable look.
export function normalizeLook(look) {
  if (look == null || validateLook(look).length) return null;
  return { ...LOOK_DEFAULT, ...look };
}

// ---------- colour maths ----------
function oklchToLinear(L, C, h) {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const inGamut = (rgb) => rgb.every((x) => x >= -1e-4 && x <= 1 + 1e-4);
// OKLCH -> linear sRGB, lowering chroma until the colour fits sRGB (keeps hue and lightness).
function fitGamut(L, C, h) {
  let rgb = oklchToLinear(L, C, h);
  if (inGamut(rgb)) return rgb;
  let lo = 0; let hi = C;
  for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; if (inGamut(oklchToLinear(L, mid, h))) lo = mid; else hi = mid; }
  rgb = oklchToLinear(L, lo, h);
  return rgb.map((x) => Math.min(1, Math.max(0, x)));
}
const toByte = (x) => {
  const v = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
};
export function oklch(L, C, h) {
  return `#${fitGamut(L, C, h).map((x) => toByte(x).toString(16).padStart(2, '0')).join('')}`;
}
export function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
export function contrast(a, b) {
  const x = luminance(a); const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
// A text colour of this hue at lightness L (or the nearest lightness that reads at `min` on every background in `bgs`).
function readable(L, C, h, bgs, min = AA) {
  const dark = bgs.every((b) => luminance(b) > 0.18); // light backgrounds: move text darker
  let l = L;
  for (let i = 0; i < 60; i++) {
    const hex = oklch(l, C, h);
    if (bgs.every((b) => contrast(hex, b) >= min)) return hex;
    l = dark ? l - 0.01 : l + 0.01;
    if (l <= 0 || l >= 1) break;
  }
  return dark ? '#000000' : '#ffffff';
}

// ---------- tokens ----------
// { css variable: value } for one app. scheme: 'light' or 'dark' (the resolved OneBase appearance).
export function lookTokens(look, scheme = 'light') {
  const k = normalizeLook(look);
  if (!k) return null;
  const h = k.hue;
  const darkBase = k.mood === 'dark' || scheme === 'dark';
  const t = {};
  if (!darkBase) {
    const bold = k.mood === 'bold';
    t.paper = bold ? oklch(0.975, 0.006, h) : oklch(0.965, 0.018, h);
    t.surface = '#ffffff';
    t.sunk = oklch(0.93, 0.022, h);
    t.line = oklch(0.91, 0.015, h);
    t.lineStrong = oklch(0.82, 0.02, h);
    t.head = bold ? oklch(0.6, 0.19, h) : t.paper;
    t.accentSoft = oklch(0.93, 0.045, h);
    t.ink = readable(0.24, 0.015, h, [t.surface, t.paper, t.sunk]);
    t.ink2 = readable(0.5, 0.025, h, [t.surface, t.paper, t.sunk]);
    t.ink3 = readable(0.56, 0.02, h, [t.surface, t.paper]);
    t.accent = readable(bold ? 0.52 : 0.42, bold ? 0.19 : 0.09, h, [t.surface, t.paper, t.accentSoft]);
    t.onAccent = readable(0.99, 0, h, [t.accent]);
    if (bold) {
      t.headInk = readable(0.99, 0, h, [t.head]);
      t.headSub = readable(0.93, 0.03, h, [t.head]);
      t.act = '#ffffff';
      t.actInk = readable(0.5, 0.19, h, [t.act]);
    } else {
      t.headInk = readable(0.28, 0.06, h, [t.head]);
      t.headSub = readable(0.46, 0.07, h, [t.head]);
      t.act = t.accent;
      t.actInk = t.onAccent;
    }
    t.scheme = 'light';
  } else {
    const boldHead = k.mood === 'bold';
    t.paper = oklch(0.16, 0.012, h);
    t.surface = oklch(0.215, 0.016, h);
    t.sunk = oklch(0.13, 0.01, h);
    t.line = oklch(0.29, 0.016, h);
    t.lineStrong = oklch(0.38, 0.02, h);
    t.head = boldHead ? oklch(0.42, 0.14, h) : t.paper;
    t.accentSoft = oklch(0.3, 0.05, h);
    t.ink = readable(0.95, 0.01, h, [t.surface, t.paper, t.sunk]);
    t.ink2 = readable(0.75, 0.02, h, [t.surface, t.paper, t.sunk]);
    t.ink3 = readable(0.68, 0.02, h, [t.surface, t.paper]);
    t.accent = readable(0.8, k.mood === 'dark' ? 0.13 : 0.1, h, [t.surface, t.paper, t.accentSoft]);
    t.onAccent = readable(0.2, 0.03, h, [t.accent]);
    t.headInk = readable(0.97, 0.01, h, [t.head]);
    t.headSub = readable(0.78, 0.05, h, [t.head]);
    t.act = boldHead ? '#ffffff' : t.accent;
    t.actInk = boldHead ? readable(0.4, 0.14, h, [t.act]) : t.onAccent;
    t.scheme = 'dark';
  }
  return t;
}

// The style attribute for one app's root: the Ledger variables re-pointed at the look's colours, plus the look's own.
export function lookStyle(look, scheme = 'light') {
  const t = lookTokens(look, scheme);
  if (!t) return '';
  const vars = {
    'color-scheme': t.scheme,
    '--paper': t.paper, '--surface': t.surface, '--sunk': t.sunk, '--line': t.line, '--line-strong': t.lineStrong,
    '--ink': t.ink, '--ink-2': t.ink2, '--ink-3': t.ink3, '--on-ink': t.scheme === 'dark' ? t.paper : '#ffffff',
    '--bg': t.paper, '--card': t.surface, '--text': t.ink, '--muted': t.ink2, '--faint': t.ink3,
    '--accent': t.accent, '--accent-soft': t.accentSoft, '--fill': t.sunk, '--shadow': `0 0 0 1px ${t.line}`,
    '--look-head': t.head, '--look-head-ink': t.headInk, '--look-head-sub': t.headSub,
    '--look-act': t.act, '--look-act-ink': t.actInk, '--look-on-accent': t.onAccent,
  };
  return Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';');
}

// Class names for one app's root: surface, shape, density and mood (the CSS in styles.css reads these).
export function lookClasses(look) {
  const k = normalizeLook(look);
  return k ? `look look-${k.surface} look-${k.shape} look-${k.density} look-${k.mood}` : '';
}

// ---------- Home tiles (S2 M3) ----------
// The tile colours for one app on Home: a soft tint of its hue with text that reads on it. `ink` is the name and the
// number, `ink2` the small caps (no opacity tricks, so both stay at AA). null when the app has no valid look, and the
// tile keeps the neutral colours from styles.css. A Dark app gets a dark tile in both modes; Bold is a little stronger.
export function tileColors(look, scheme = 'light') {
  const k = normalizeLook(look);
  if (!k) return null;
  const h = k.hue;
  const bold = k.mood === 'bold';
  const dark = k.mood === 'dark' || scheme === 'dark';
  const bg = dark ? oklch(bold ? 0.34 : 0.3, bold ? 0.085 : 0.055, h) : oklch(bold ? 0.86 : 0.915, bold ? 0.09 : 0.05, h);
  const ink = dark ? readable(0.93, 0.05, h, [bg]) : readable(0.3, 0.07, h, [bg]);
  const ink2 = dark ? readable(0.8, 0.05, h, [bg]) : readable(0.42, 0.07, h, [bg]);
  return { bg, ink, ink2 };
}

// The 12 hue swatches of the look sheet: every 30 degrees.
export const HUE_STEPS = Object.freeze(Array.from({ length: 12 }, (_, i) => i * 30));
// A swatch colour for a hue (a fixed lightness and chroma, so the row reads as one set).
export const swatchColor = (hue) => oklch(0.66, 0.15, hue);
export const lookEquals = (a, b) => {
  const x = normalizeLook(a); const y = normalizeLook(b);
  if (!x || !y) return !x && !y;
  return LOOK_KEYS.every((key) => x[key] === y[key]);
};
