// Home: the apps stored on this device. A new install goes to first run (welcome.tsx) before it gets here.
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { firstRunDone, loadInterfaces, type Interface } from '../store';
import { FONT, RADIUS, useTheme } from '../render/theme';

export default function Home() {
  const t = useTheme();
  const router = useRouter();
  const [apps, setApps] = useState<Interface[]>([]);
  useFocusEffect(useCallback(() => { setApps(loadInterfaces()); }, []));
  if (!firstRunDone()) return <Redirect href="/welcome" />; // a new install picks a goal first (src/app/welcome.tsx)
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={s.content} style={{ backgroundColor: t.bg }}>
      <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 28, fontWeight: FONT.semi }}>Your apps</Text>
      <Text style={{ color: t.ink3, fontSize: 14 }}>Everything stays on this phone.</Text>
      {apps.length === 0 ? <Text style={{ color: t.ink3, fontSize: 16 }}>No apps yet.</Text> : (
        <View style={s.grid}>
          {apps.map((a) => (
            <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={`Open ${a.spec.name}`} onPress={() => router.push({ pathname: '/app/[id]', params: { id: a.id } })}
              style={({ pressed }) => [s.card, { backgroundColor: t.card, borderColor: t.line, opacity: pressed ? 0.85 : 1 }]}>
              <Text style={{ fontSize: 32 }}>{a.spec.icon || '◻︎'}</Text>
              <Text numberOfLines={2} style={{ color: t.ink, fontSize: 17, fontWeight: FONT.semi }}>{a.spec.name}</Text>
              {a.spec.description ? <Text numberOfLines={3} style={{ color: t.ink3, fontSize: 13 }}>{a.spec.description}</Text> : null}
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 48 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  card: { flexGrow: 1, flexBasis: '45%', minHeight: 140, borderWidth: 1, borderRadius: RADIUS, padding: 16, gap: 6 },
});
