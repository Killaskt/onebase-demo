// Toolkit nodes: containers (stack, row, grid, scroller, section) and elements (text, number, badge, icon, ring, divider, spacer).
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { useRun } from './context';
import { FONT, NUMBER_SIZE, RADIUS, ROLE_STYLE, SPACE, sharedStyle, toneColor, useTheme } from './theme';
import type { M } from './types';

type Draw = (m: M) => ReactNode;

const JUSTIFY: Record<string, ViewStyle['justifyContent']> = { start: 'flex-start', center: 'center', end: 'flex-end', between: 'space-between' };

export function Container({ model, draw }: { model: M; draw: Draw }) {
  const t = useTheme();
  const base = sharedStyle(t, model.shared);
  const kids = model.children as M[];
  if (!kids.length) return model.empty ? <Text style={{ color: t.ink3, fontSize: 15 }}>{model.empty}</Text> : null;
  const gap = base.gap ?? SPACE.sm;
  if (model.type === 'scroller') {
    return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[base, { gap, flexDirection: 'row' }]}>{kids.map((k) => <View key={k.addr}>{draw(k.content)}</View>)}</ScrollView>;
  }
  if (model.type === 'row') {
    return (
      <View style={[base, { flexDirection: 'row', flexWrap: model.wrap ? 'wrap' : 'nowrap', alignItems: base.alignItems ?? 'center', justifyContent: JUSTIFY[model.justify] ?? 'flex-start', gap }]}>
        {kids.map((k) => {
          const c = k.cell;
          const st: ViewStyle = c && c.kind === 'width' ? (c.width === 'fit' ? { flexShrink: 0 } : { flex: Number(c.width) }) : {};
          return <View key={k.addr} style={st}>{draw(k.content)}</View>;
        })}
      </View>
    );
  }
  if (model.type === 'grid') {
    const cols = Number(model.columns) || 2;
    const aspect = model.aspect === 'square' ? 1 : model.aspect === 'wide' ? 2 : model.aspect === 'tall' ? 0.7 : undefined;
    return (
      <View style={[base, { flexDirection: 'row', flexWrap: 'wrap', gap }]}>
        {kids.map((k) => {
          const span = k.cell && k.cell.kind === 'span' ? Math.min(cols, Number(k.cell.span)) : 1;
          // Percent widths minus the gaps keep `cols` cells per line.
          const pct = (span / cols) * 100;
          return <View key={k.addr} style={{ width: `${pct}%`, flexGrow: 1, flexBasis: `${pct - 3}%`, maxWidth: `${pct}%`, aspectRatio: span === 1 ? aspect : undefined }}>{draw(k.content)}</View>;
        })}
      </View>
    );
  }
  return <View style={[base, { gap }]}>{kids.map((k) => <View key={k.addr}>{draw(k.content)}</View>)}</View>;
}

export function Section({ model, draw }: { model: M; draw: Draw }) {
  const t = useTheme();
  const run = useRun();
  const [open, setOpen] = useState<boolean>(model.open !== false);
  const kids = model.children as M[];
  return (
    <View style={[sharedStyle(t, model.shared), { gap: SPACE.sm }]}>
      <View style={s.sectionHead}>
        <Pressable disabled={!model.collapsible} onPress={() => setOpen((o) => !o)} accessibilityRole={model.collapsible ? 'button' : undefined} style={{ flex: 1 }}>
          <Text style={{ color: t.ink, fontSize: 17, fontWeight: FONT.semi }}>{model.title}{model.collapsible ? (open ? '  ˅' : '  ›') : ''}</Text>
          {model.subtitle ? <Text style={{ color: t.ink3, fontSize: 13 }}>{model.subtitle}</Text> : null}
        </Pressable>
        {model.action ? <Pressable accessibilityRole="button" onPress={() => run(model.action.action)}><Text style={{ color: t.accent, fontSize: 15, fontWeight: FONT.semi }}>{model.action.label}</Text></Pressable> : null}
      </View>
      {open ? (kids.length ? kids.map((k) => <View key={k.addr}>{draw(k.content)}</View>) : model.empty ? <Text style={{ color: t.ink3, fontSize: 15 }}>{model.empty}</Text> : null) : null}
    </View>
  );
}

export function TextNode({ model }: { model: M }) {
  const t = useTheme();
  const style = [ROLE_STYLE[model.role] || ROLE_STYLE.body, { color: toneColor(t, model.shared && model.shared.tone) }];
  return <View style={sharedStyle(t, model.shared)}>{(model.paragraphs as string[]).map((p, i) => <Text key={i} style={[style, i > 0 && { marginTop: 6 }]}>{p}</Text>)}</View>;
}

export function NumberNode({ model }: { model: M }) {
  const t = useTheme();
  const trend = model.trend as M | null;
  const trendColor = trend ? toneColor(t, trend.tone === 'good' ? 'good' : trend.tone === 'bad' ? 'bad' : 'muted') : t.ink3;
  return (
    <View style={[sharedStyle(t, model.shared), { gap: 2 }]} accessible accessibilityLabel={model.aria}>
      {model.label ? <Text style={{ color: t.ink3, fontSize: 13 }}>{model.label}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
        {model.value !== null ? <Text style={{ color: toneColor(t, model.shared && model.shared.tone), fontSize: NUMBER_SIZE[model.size] || 28, fontWeight: FONT.semi }}>{model.value}</Text> : null}
        {model.unit ? <Text style={{ color: t.ink3, fontSize: model.unitIsCaption ? 15 : 14 }}>{model.unit}</Text> : null}
      </View>
      {trend ? <Text style={{ color: trendColor, fontSize: 13 }}>{trend.arrow} {trend.text}</Text> : null}
    </View>
  );
}

export function BadgeNode({ model }: { model: M }) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }, sharedStyle(t, model.shared)]}>
      {(model.items as string[]).map((b, i) => <View key={i} style={{ backgroundColor: t.accentSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}><Text style={{ color: t.accent, fontSize: 13, fontWeight: FONT.semi }}>{b}</Text></View>)}
    </View>
  );
}

export function IconNode({ model }: { model: M }) {
  const t = useTheme();
  return <Text style={[sharedStyle(t, model.shared) as object, { fontSize: model.size === 'lg' ? 40 : model.size === 'sm' ? 20 : 28 }]}>{model.emoji}</Text>;
}

export function RingNode({ model }: { model: M }) {
  const t = useTheme();
  const d = model.size === 'lg' ? 110 : model.size === 'sm' ? 64 : 88;
  const color = model.state === 'over' ? t.warn : model.state === 'met' ? t.good : t.accent;
  const pct = Math.max(0, Math.min(100, Number(model.pct) || 0));
  return (
    <View style={[sharedStyle(t, model.shared), { alignItems: 'center', gap: 6 }]} accessible accessibilityLabel={model.aria}>
      <View style={{ width: d, height: d, borderRadius: d / 2, borderWidth: 6, borderColor: model.state === 'part' ? t.sunk : color, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: t.ink, fontSize: model.long ? 14 : 20, fontWeight: FONT.semi }}>{model.value}</Text>
        {model.unit ? <Text style={{ color: t.ink3, fontSize: 11 }}>{model.unit}</Text> : null}
      </View>
      <View style={{ width: d, height: 4, borderRadius: 2, backgroundColor: t.sunk, overflow: 'hidden' }}><View style={{ width: `${pct}%`, height: 4, backgroundColor: color }} /></View>
      {model.label ? <Text style={{ color: t.ink3, fontSize: 13 }}>{model.label}</Text> : null}
    </View>
  );
}

export const DividerNode = () => { const t = useTheme(); return <View style={{ height: 1, backgroundColor: t.line }} />; };
export const SpacerNode = ({ model }: { model: M }) => <View style={{ height: model.size === 'lg' ? SPACE.xl : model.size === 'sm' ? SPACE.sm : SPACE.lg }} />;

const s = StyleSheet.create({ sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: RADIUS } });
