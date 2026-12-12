// One screen of an app, drawn from screenModel(): the hero, then every block in order.
import { StyleSheet, Text, View } from 'react-native';
import { Node } from './Node';
import { FONT, useTheme } from './theme';
import type { M } from './types';

export function ScreenView({ model, saves = 0, hideTitle }: { model: M; saves?: number; hideTitle?: string }) {
  const t = useTheme();
  return (
    <View style={s.col}>
      {model.title && model.title !== hideTitle ? <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 24, fontWeight: FONT.semi }}>{model.title}</Text> : null}
      {model.hero ? <Node model={model.hero} saves={saves} /> : null}
      {(model.blocks as M[]).map((b) => <Node key={b.ref} model={b} saves={saves} />)}
    </View>
  );
}
const s = StyleSheet.create({ col: { gap: 16 } });
