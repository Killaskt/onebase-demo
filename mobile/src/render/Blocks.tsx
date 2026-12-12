// Stats, filter chips, search, list and button blocks.
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRun } from './context';
import { FONT, RADIUS, useTheme } from './theme';
import type { M } from './types';

// The field's own box is the container around it; on the web build the browser adds a focus outline inside it (visible in dark mode).
const NO_OUTLINE = Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0, borderWidth: 0 } as object) : null;

export function StatsBlock({ model }: { model: M }) {
  const t = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {model.title ? <Text style={[s.title, { color: t.ink }]}>{model.title}</Text> : null}
      <View style={s.tiles}>
        {(model.items as M[]).map((it, i) => (
          <View key={i} style={[s.tile, { backgroundColor: t.card, borderColor: t.line }]} accessibilityLabel={`${it.label}: ${it.value}`}>
            <Text style={{ color: t.ink3, fontSize: 13 }}>{it.label}</Text>
            <Text style={{ color: t.ink, fontSize: 24, fontWeight: FONT.semi }}>{it.value}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function FilterBlock({ model }: { model: M }) {
  const t = useTheme();
  const run = useRun();
  const options = model.options as M[];
  if (model.kind === 'period') {
    return (
      <View accessibilityRole="radiogroup" accessibilityLabel={model.ariaLabel} style={[s.seg, { backgroundColor: t.sunk }]}>
        {options.map((o) => (
          <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ selected: o.on }} onPress={() => run(o.action)}
            style={[s.segBtn, o.on && { backgroundColor: t.card, borderColor: t.line, borderWidth: 1 }]}>
            <Text style={{ color: o.on ? t.ink : t.ink2, fontSize: 14, fontWeight: o.on ? FONT.semi : FONT.regular }}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
    );
  }
  return (
    <View accessibilityLabel={model.ariaLabel} style={s.chips}>
      {options.map((o) => (
        <Pressable key={o.value || 'all'} accessibilityRole="button" accessibilityState={{ selected: o.on }} onPress={() => run(o.action)}
          style={[s.chip, { borderColor: o.on ? t.accent : t.line, backgroundColor: o.on ? t.accentSoft : t.card }]}>
          <Text style={{ color: o.on ? t.accent : t.ink2, fontSize: 14, fontWeight: o.on ? FONT.semi : FONT.regular }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function SearchBlock({ model }: { model: M }) {
  const t = useTheme();
  const run = useRun();
  const set = (text: string) => run({ act: 'search-set', args: { block: model.ref } }, { text });
  return (
    <View style={[s.search, { backgroundColor: t.card, borderColor: t.line }]}>
      <TextInput
        value={model.text} onChangeText={set} placeholder={model.placeholder} placeholderTextColor={t.ink3} accessibilityLabel={model.ariaLabel}
        autoCapitalize="none" autoCorrect={false} returnKeyType="search" clearButtonMode="never" style={[{ flex: 1, color: t.ink, fontSize: 16, minHeight: 44 }, NO_OUTLINE]}
      />
      {model.text ? <Pressable accessibilityLabel="Clear search" hitSlop={8} onPress={() => run(model.clear)}><Text style={{ color: t.ink3, fontSize: 18 }}>✕</Text></Pressable> : null}
    </View>
  );
}

export function ListBlock({ model }: { model: M }) {
  const t = useTheme();
  const run = useRun();
  const rows = model.rows as M[];
  return (
    <View style={{ gap: 8 }}>
      {model.title ? <Text style={[s.title, { color: t.ink }]}>{model.title}</Text> : null}
      {model.rule ? <Text style={{ color: t.ink3, fontSize: 13 }}>{model.rule.text}</Text> : null}
      <View style={[s.list, { backgroundColor: t.card, borderColor: t.line }]}>
        {rows.length === 0 ? <Text style={{ color: t.ink3, fontSize: 15, padding: 16 }}>{model.empty || 'Nothing here yet.'}</Text> : rows.map((r, i) => {
          const inner = (
            <>
              {r.rank ? <Text style={{ color: t.ink3, fontSize: 14, width: 22 }}>{r.rank}</Text> : null}
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ color: t.ink, fontSize: 16, fontWeight: FONT.semi }}>{r.title}</Text>
                {r.subtitle ? <Text numberOfLines={r.subtitleClamp ? 1 : 2} style={{ color: t.ink3, fontSize: 14 }}>{r.subtitle}</Text> : null}
              </View>
              {r.value ? <Text style={{ color: t.ink2, fontSize: 15 }}>{r.value}</Text> : null}
              {r.open ? <Text style={{ color: t.ink3, fontSize: 18 }}>›</Text> : null}
            </>
          );
          const style = [s.row, i > 0 && { borderTopWidth: 1, borderTopColor: t.line }];
          // A row that opens a screen opens it on tap (and shows a pencil for editing); a row that only edits opens the sheet on tap.
          if (r.open && r.edit) {
            return (
              <View key={r.id} style={[style, { paddingRight: 4 }]}>
                <Pressable accessibilityRole="button" accessibilityLabel={r.label} onPress={() => run(r.open)} style={s.rowMain}>{inner}</Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${r.label}`} hitSlop={4} onPress={() => run(r.edit)} style={s.pencil}><Text style={{ color: t.ink3, fontSize: 18 }}>✎</Text></Pressable>
              </View>
            );
          }
          if (r.open || r.edit) {
            return <Pressable key={r.id} accessibilityRole="button" accessibilityLabel={r.edit ? `Edit ${r.label}` : r.label} onPress={() => run(r.open || r.edit)} style={style}>{inner}{r.edit ? <Text style={{ color: t.ink3, fontSize: 16 }}>✎</Text> : null}</Pressable>;
          }
          return <View key={r.id} style={style} accessibilityLabel={r.label}>{inner}</View>;
        })}
      </View>
    </View>
  );
}

export function ButtonBlock({ model }: { model: M }) {
  const t = useTheme();
  const run = useRun();
  const primary = model.style === 'primary';
  return (
    <Pressable accessibilityRole="button" onPress={() => run(model.action)}
      style={({ pressed }) => [s.button, primary ? { backgroundColor: t.accent } : { backgroundColor: t.card, borderColor: t.line, borderWidth: 1 }, pressed && { opacity: 0.85 }]}>
      <Text style={{ color: primary ? t.onAccent : t.ink, fontSize: 16, fontWeight: FONT.semi }}>{model.label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 17, fontWeight: FONT.semi },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { flexGrow: 1, flexBasis: '45%', borderWidth: 1, borderRadius: RADIUS, padding: 14, gap: 2 },
  seg: { flexDirection: 'row', borderRadius: 12, padding: 3, gap: 2 },
  segBtn: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 9, borderWidth: 1, borderColor: 'transparent' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, minHeight: 36, justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, gap: 8 },
  list: { borderWidth: 1, borderRadius: RADIUS, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, minHeight: 52 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pencil: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
});
