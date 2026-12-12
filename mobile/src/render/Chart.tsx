// A chart block drawn with plain views: bars (a row per group) or a line (dots joined by thin rotated views). No chart library.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { FONT, RADIUS, useTheme, type Theme } from './theme';
import type { M } from './types';

const H = 140;
const PAD = 10;

function Line({ model, t }: { model: M; t: Theme }) {
  const [w, setW] = useState(0);
  const pts = model.points as M[];
  const ys = pts.map((p) => p.y as number);
  const lo = Math.min(...ys), hi = Math.max(...ys);
  const span = hi - lo || 1;
  const xy = pts.map((p, i) => ({
    x: PAD + (pts.length === 1 ? (w - 2 * PAD) / 2 : (i * (w - 2 * PAD)) / (pts.length - 1)),
    y: PAD + (1 - (p.y - lo) / span) * (H - 2 * PAD),
  }));
  const max = pts[model.maxIndex];
  return (
    <View>
      <View style={[s.plot, { borderColor: t.line, backgroundColor: t.sunk }]} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessibilityLabel={`${model.title || 'Chart'}: ${pts.length} points, highest ${max ? max.yLabel : ''}`}>
        {w > 0 ? xy.slice(1).map((b, i) => {
          const a = xy[i];
          const len = Math.hypot(b.x - a.x, b.y - a.y);
          return <View key={`l${i}`} style={{ position: 'absolute', left: a.x, top: a.y - 1, width: len, height: 2, backgroundColor: t.accent, transformOrigin: 'left center', transform: [{ rotate: `${Math.atan2(b.y - a.y, b.x - a.x)}rad` }] }} />;
        }) : null}
        {w > 0 ? xy.map((p, i) => <View key={`d${i}`} style={{ position: 'absolute', left: p.x - 3.5, top: p.y - 3.5, width: 7, height: 7, borderRadius: 4, backgroundColor: i === model.maxIndex ? t.good : t.accent }} />) : null}
      </View>
      <View style={s.axis}>
        <Text style={[s.axisText, { color: t.ink3 }]}>{pts[0].xLabel}</Text>
        {max ? <Text style={[s.axisText, { color: t.ink2 }]}>High {max.yLabel}</Text> : null}
        <Text style={[s.axisText, { color: t.ink3 }]}>{pts[pts.length - 1].xLabel}</Text>
      </View>
    </View>
  );
}

function Bars({ model, t }: { model: M; t: Theme }) {
  return (
    <View style={{ gap: 10 }}>
      {(model.bars as M[]).map((b, i) => (
        <View key={i} accessibilityLabel={`${b.label}: ${b.valueLabel}`}>
          <View style={s.barHead}>
            <Text numberOfLines={1} style={{ color: t.ink2, fontSize: 14, flex: 1 }}>{b.label}</Text>
            <Text style={{ color: t.ink, fontSize: 14, fontWeight: FONT.semi }}>{b.valueLabel}</Text>
          </View>
          <View style={[s.track, { backgroundColor: t.sunk }]}><View style={{ width: `${b.pct}%`, height: 8, borderRadius: 4, backgroundColor: t.accent }} /></View>
        </View>
      ))}
    </View>
  );
}

export function ChartBlock({ model }: { model: M }) {
  const t = useTheme();
  const kind = model.kind as string;
  return (
    <View style={[s.card, { backgroundColor: t.card, borderColor: t.line }]}>
      {model.title ? <Text style={[s.title, { color: t.ink }]}>{model.title}</Text> : null}
      {kind === 'empty' ? <Text style={{ color: t.ink3, fontSize: 15 }}>{model.emptyText || 'No data yet.'}</Text>
        : kind === 'bar' ? <Bars model={model} t={t} /> : <Line model={model} t={t} />}
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: RADIUS, padding: 16, gap: 12 },
  title: { fontSize: 17, fontWeight: FONT.semi },
  plot: { height: H, borderWidth: 1, borderRadius: 10, overflow: 'hidden' },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  axisText: { fontSize: 12 },
  barHead: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
});
