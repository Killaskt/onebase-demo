import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { StyleSheet, Text, View } from 'react-native';
import { openDevice, warmUp } from '../device';
import { FONT, useTheme } from '../render/theme';

export default function RootLayout() {
  const t = useTheme();
  // Open the database before any screen draws. On a phone this is synchronous (expo-sqlite's sync API), so there is no
  // loading state; the web preview waits once for the SQLite worker first.
  const [failure, setFailure] = useState<string | null>(null);
  const [ready, setReady] = useState(Platform.OS !== 'web');
  const open = () => { try { openDevice(); return null; } catch (e) { return e instanceof Error ? e.message : String(e); } };
  const [first] = useState<string | null>(() => (Platform.OS === 'web' ? null : open()));
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    warmUp().then(() => { setFailure(open()); setReady(true); }, (e) => { setFailure(e instanceof Error ? e.message : String(e)); setReady(true); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ready) return <View style={[s.fail, { backgroundColor: t.bg }]}><Text style={{ color: t.ink3, fontSize: 14 }}>Opening…</Text></View>;
  const problem = failure ?? first;
  if (problem) {
    return (
      <View style={[s.fail, { backgroundColor: t.bg }]}>
        <Text style={{ color: t.ink, fontSize: 18, fontWeight: FONT.semi }}>OneBase can’t open its data</Text>
        <Text style={{ color: t.ink3, fontSize: 14, textAlign: 'center' }}>{problem}</Text>
      </View>
    );
  }
  return (
    <>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerStyle: { backgroundColor: t.bg }, headerTintColor: t.ink, headerTitleStyle: { fontWeight: FONT.semi }, headerShadowVisible: false, contentStyle: { backgroundColor: t.bg } }}>
        <Stack.Screen name="index" options={{ title: 'OneBase' }} />
        <Stack.Screen name="app/[id]" options={{ title: '' }} />
        <Stack.Screen name="welcome" options={{ headerShown: false, gestureEnabled: false }} />
      </Stack>
    </>
  );
}

const s = StyleSheet.create({ fail: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 } });
