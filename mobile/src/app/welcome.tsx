// First run (docs/native-v1.md N5): three screens, goal, then data, then a ready-made app. No account, no AI call, no
// network: the app is a spec that ships with OneBase (js/native-apps.js) and is installed into this phone's database.
// Whether it has been done is kept in the database (src/store.js, _ob_meta), not in AsyncStorage.
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { finishFirstRun, getInterface } from '../store';
import { FONT, RADIUS, useTheme } from '../render/theme';

type Goal = 'fitness' | 'money' | 'other';
type Data = 'health' | 'file' | 'type';
type Option = { key: Data; label: string; note?: string; off?: boolean };

const GOALS: { key: Goal; icon: string; label: string; note: string }[] = [
  { key: 'fitness', icon: '🏃', label: 'Fitness', note: 'Workouts, steps and weight' },
  { key: 'money', icon: '💸', label: 'Money', note: 'Spending, month by month' },
  { key: 'other', icon: '✨', label: 'Something else', note: 'Start with a few example apps' },
];
// What each goal can bring in. A choice that cannot work yet is shown, disabled, with the reason.
const SOURCES: Record<'fitness' | 'money', Option[]> = {
  fitness: [
    { key: 'health', label: 'Apple Health (coming soon)', note: 'Needs the full iPhone build; not in this preview.', off: true },
    { key: 'file', label: 'Import a file (coming soon)', note: 'Picking a file arrives in a later update.', off: true },
    { key: 'type', label: 'I’ll type it in', note: 'Log workouts, steps and weight yourself.' },
  ],
  money: [
    { key: 'file', label: 'Import a bank CSV (coming soon)', note: 'Picking a file arrives in a later update.', off: true },
    { key: 'type', label: 'I’ll type it in', note: 'Log each expense in a few seconds.' },
  ],
};
const READY: Record<'fitness' | 'money', string[]> = {
  fitness: ['Log a workout, your steps or your weight', 'See your active minutes this week', 'Edit or delete any entry, with Undo'],
  money: ['Log an expense in a few seconds', 'See what you spent this month and where', 'Edit or delete any entry, with Undo'],
};

export default function Welcome() {
  const t = useTheme();
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [appId, setAppId] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const opening = useRef(false);

  const toHome = () => router.replace('/');
  const open = (id: string | null) => {
    if (opening.current) return;
    opening.current = true;
    if (!id) { toHome(); return; }
    router.replace('/');
    router.push({ pathname: '/app/[id]', params: { id } });
  };
  const pickGoal = (g: Goal) => {
    setGoal(g);
    if (g === 'other') {
      try { finishFirstRun('other'); toHome(); } catch (e) { setFailure(e instanceof Error ? e.message : String(e)); }
      return;
    }
    setStep(2);
  };
  const pickData = (d: Data) => {
    if (goal !== 'fitness' && goal !== 'money') return;
    try { setAppId(finishFirstRun(goal, d)); setStep(3); } catch (e) { setFailure(e instanceof Error ? e.message : String(e)); }
  };
  // Screen 3 shows the app for a moment, then opens it.
  useEffect(() => {
    if (step !== 3 || !appId) return;
    const h = setTimeout(() => open(appId), 1800);
    return () => clearTimeout(h);
  }, [step, appId]); // eslint-disable-line react-hooks/exhaustive-deps

  const spec = step === 3 && appId ? getInterface(appId)?.spec : null;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.dots} accessibilityLabel={`Step ${step} of 3`}>{[1, 2, 3].map((n) => <View key={n} style={[s.dot, { backgroundColor: n <= step ? t.accent : t.line }]} />)}</View>
        {step === 1 ? (
          <>
            <Text accessibilityRole="header" style={[s.h1, { color: t.ink }]}>What do you want to keep track of?</Text>
            <Text style={{ color: t.ink3, fontSize: 16 }}>Bring your data, get the tool you want. It all stays on this phone.</Text>
            <View style={{ gap: 12, marginTop: 8 }}>
              {GOALS.map((g) => (
                <Pressable key={g.key} accessibilityRole="button" accessibilityLabel={g.label} onPress={() => pickGoal(g.key)} style={({ pressed }) => [s.card, { backgroundColor: t.card, borderColor: t.line, opacity: pressed ? 0.85 : 1 }]}>
                  <Text style={{ fontSize: 30 }}>{g.icon}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: t.ink, fontSize: 18, fontWeight: FONT.semi }}>{g.label}</Text>
                    <Text style={{ color: t.ink3, fontSize: 14 }}>{g.note}</Text>
                  </View>
                  <Text style={{ color: t.ink3, fontSize: 18 }}>›</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}
        {step === 2 && (goal === 'fitness' || goal === 'money') ? (
          <>
            <Pressable accessibilityRole="button" onPress={() => setStep(1)} style={s.back}><Text style={{ color: t.accent, fontSize: 16 }}>‹ Back</Text></Pressable>
            <Text accessibilityRole="header" style={[s.h1, { color: t.ink }]}>Where does the data come from?</Text>
            <View style={{ gap: 12, marginTop: 8 }}>
              {SOURCES[goal].map((o) => (
                <Pressable key={o.key} accessibilityRole="button" accessibilityLabel={o.label} accessibilityState={{ disabled: !!o.off }} disabled={o.off} onPress={() => pickData(o.key)}
                  style={({ pressed }) => [s.card, { backgroundColor: o.off ? t.sunk : t.card, borderColor: t.line, opacity: o.off ? 0.7 : pressed ? 0.85 : 1 }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: o.off ? t.ink3 : t.ink, fontSize: 18, fontWeight: FONT.semi }}>{o.label}</Text>
                    {o.note ? <Text style={{ color: t.ink3, fontSize: 14 }}>{o.note}</Text> : null}
                  </View>
                  {o.off ? null : <Text style={{ color: t.ink3, fontSize: 18 }}>›</Text>}
                </Pressable>
              ))}
            </View>
          </>
        ) : null}
        {step === 3 ? (
          <>
            <Text style={{ fontSize: 56, marginTop: 8 }}>{spec?.icon || '✅'}</Text>
            <Text accessibilityRole="header" style={[s.h1, { color: t.ink }]}>{spec ? `Your ${spec.name} app is ready` : 'Setting up…'}</Text>
            <View style={{ gap: 8 }}>{(goal === 'fitness' || goal === 'money' ? READY[goal] : []).map((l) => <Text key={l} style={{ color: t.ink2, fontSize: 16 }}>✓  {l}</Text>)}</View>
            <Pressable accessibilityRole="button" onPress={() => open(appId)} style={({ pressed }) => [s.primary, { backgroundColor: t.accent, opacity: pressed ? 0.85 : 1 }]}>
              <Text style={{ color: t.onAccent, fontSize: 17, fontWeight: FONT.semi }}>Open {spec ? spec.name : 'it'}</Text>
            </Pressable>
          </>
        ) : null}
        {failure ? <Text accessibilityRole="alert" style={{ color: t.bad, fontSize: 14 }}>{failure}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  content: { padding: 24, gap: 14, paddingTop: 32 },
  dots: { flexDirection: 'row', gap: 6, marginBottom: 12 },
  dot: { width: 28, height: 4, borderRadius: 2 },
  h1: { fontSize: 28, lineHeight: 34, fontWeight: FONT.semi },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: 1, borderRadius: RADIUS, padding: 16, minHeight: 72 },
  back: { minHeight: 36, justifyContent: 'center' },
  primary: { minHeight: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
});
