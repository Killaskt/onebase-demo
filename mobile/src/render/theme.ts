// One place for every colour, size and spacing step the phone renderer uses. Light and dark follow the phone's setting.
// Weights: 400 and 600 only (the bundled fonts have no 700).
import { useColorScheme, type TextStyle, type ViewStyle } from 'react-native';

export const palettes = {
  light: {
    bg: '#F7F5F0', card: '#FFFFFF', sunk: '#EFECE5', ink: '#1F1D1A', ink2: '#55514A', ink3: '#6D695F', line: '#E2DED5',
    accent: '#1F6F5C', accentSoft: '#DCEEE8', onAccent: '#FFFFFF', good: '#2E7D32', warn: '#9A5B00', bad: '#B3261E',
  },
  dark: {
    bg: '#121211', card: '#1C1B19', sunk: '#262421', ink: '#F2EFE8', ink2: '#C9C4B8', ink3: '#9A9588', line: '#34322D',
    accent: '#5CC4A8', accentSoft: '#1D3A32', onAccent: '#0B1F19', good: '#66BB6A', warn: '#E0A030', bad: '#F2766E',
  },
};
export type Palette = typeof palettes.light;
export type Theme = Palette & { dark: boolean };

export function useTheme(): Theme {
  const dark = useColorScheme() === 'dark';
  return { ...(dark ? palettes.dark : palettes.light), dark };
}

/** The spec's spacing steps (none to xl) as points. */
export const SPACE: Record<string, number> = { none: 0, xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const RADIUS = 14;
export const FONT = { regular: '400', semi: '600' } as const;

/** Text sizes by role (text node) and by size (number node). */
export const ROLE_STYLE: Record<string, TextStyle> = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: FONT.semi },
  title: { fontSize: 20, lineHeight: 26, fontWeight: FONT.semi },
  body: { fontSize: 16, lineHeight: 22, fontWeight: FONT.regular },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: FONT.regular },
};
export const NUMBER_SIZE: Record<string, number> = { md: 28, lg: 40, xl: 56 };

/** A tone (default, muted, accent, good, warn, bad) as a text colour. */
export function toneColor(t: Theme, tone?: string | null): string {
  switch (tone) {
    case 'muted': return t.ink3;
    case 'accent': return t.accent;
    case 'good': return t.good;
    case 'warn': return t.warn;
    case 'bad': return t.bad;
    default: return t.ink;
  }
}

export type Shared = { gap?: string; pad?: string; surface?: string; tone?: string; align?: string } | null | undefined;

/** The shared attributes of a container or element (gap, pad, surface, align) as a view style. */
export function sharedStyle(t: Theme, s: Shared): ViewStyle {
  if (!s) return {};
  const out: { -readonly [K in keyof ViewStyle]: ViewStyle[K] } = {};
  if (s.gap && SPACE[s.gap] !== undefined) out.gap = SPACE[s.gap];
  if (s.pad && SPACE[s.pad] !== undefined) out.padding = SPACE[s.pad];
  if (s.surface && s.surface !== 'plain') {
    out.backgroundColor = s.surface === 'card' ? t.card : s.surface === 'sunk' ? t.sunk : t.accentSoft;
    out.borderRadius = RADIUS;
    if (s.surface === 'card') { out.borderWidth = 1; out.borderColor = t.line; }
    if (out.padding === undefined) out.padding = SPACE.md;
  }
  if (s.align === 'center') out.alignItems = 'center';
  else if (s.align === 'end') out.alignItems = 'flex-end';
  else if (s.align === 'start') out.alignItems = 'flex-start';
  return out;
}
