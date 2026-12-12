// Opens one app: its tabs (or a segmented control) on top, the screen below. The screen is drawn from screenModel() by
// the shared core; taps go through perform() (js/render-actions.js) and the model is read again after every action.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { initialView, normalizeView, currentScreen, perform, tabScreens } from '../../../../js/render-actions.js';
import { screenModel } from '../../../../js/render-model.js';
import { getInterface } from '../../store';
import { ActionContext, ScreenView, type Action, type M, type PerformResult, type RunAction } from '../../render';
import { FONT, RADIUS, useTheme } from '../../render/theme';

type View_ = { stack: string[]; filters: Record<string, string | null> };

export default function OpenApp() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [version, setVersion] = useState(0); // bumps after every action: the model is read again
  const [saves, setSaves] = useState(0); // bumps after a save: forms start over
  const [toast, setToast] = useState<string | null>(null);
  const iface = useMemo(() => getInterface(String(id)), [id, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setViewState] = useState<View_ | null>(null);
  const viewRef = useRef<View_ | null>(null);
  const setView = (v: View_) => { viewRef.current = v; setViewState(v); };
  useEffect(() => { if (iface && !viewRef.current) setView(initialView(iface)); }, [iface]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!toast) return; const h = setTimeout(() => setToast(null), 2600); return () => clearTimeout(h); }, [toast]);

  const run: RunAction = (action: Action, payload) => {
    if (!iface || !viewRef.current) return { ok: false };
    const r: PerformResult = perform(iface, viewRef.current, action, payload || {});
    if (r.view) setView(r.view);
    if (action.act === 'submit-form' && r.ok) setSaves((n) => n + 1);
    // A form shows its own error under the button; everything else says it in the toast.
    if (r.message && (r.ok || action.act !== 'submit-form')) setToast(r.message);
    setVersion((n) => n + 1);
    return { ok: r.ok, message: r.message, unsupported: r.unsupported };
  };

  const cur = iface && view ? normalizeView(iface, view) : null;
  const top = iface && cur ? currentScreen(iface, cur) : null;
  const model = useMemo<M | null>(() => {
    if (!iface || !cur || !top) return null;
    try { return screenModel(iface, top.id, { row: top.row, filters: cur.filters }); } catch (e) { return { id: top.id, title: '', blocks: [{ type: 'error', ref: 'error', error: e instanceof Error ? e.message : String(e) }] }; }
  }, [iface, view, version]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!iface) return <View style={[s.center, { backgroundColor: t.bg }]}><Text style={{ color: t.ink3, fontSize: 16 }}>That app is not on this phone.</Text></View>;
  const tabs = tabScreens(iface) as { screen: string; label: string; icon?: string }[];
  const active = cur ? cur.stack[0].split(':')[0] : '';
  const deep = cur ? cur.stack.length > 1 : false;
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Stack.Screen options={{ title: `${iface.spec.icon || ''} ${iface.spec.name}`.trim() }} />
      {tabs.length > 1 ? (
        <View style={[s.tabs, { backgroundColor: t.sunk }]} accessibilityRole="tablist">
          {tabs.map((tab) => {
            const on = tab.screen === active;
            return (
              <Pressable key={tab.screen} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => run({ act: 'open-tab', args: { screen: tab.screen } })}
                style={[s.tab, on && { backgroundColor: t.card, borderColor: t.line, borderWidth: 1 }]}>
                <Text numberOfLines={1} style={{ color: on ? t.ink : t.ink2, fontSize: 14, fontWeight: on ? FONT.semi : FONT.regular }}>{tab.icon ? `${tab.icon} ` : ''}{tab.label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
        {deep ? <Pressable accessibilityRole="button" onPress={() => run({ act: 'go', args: { to: 'back' } })} style={s.back}><Text style={{ color: t.accent, fontSize: 16 }}>‹ Back</Text></Pressable> : null}
        <ActionContext.Provider value={run}>{model ? <ScreenView model={model} saves={saves} hideTitle={iface.spec.name} /> : null}</ActionContext.Provider>
      </ScrollView>
      {toast ? <View pointerEvents="none" style={s.toastWrap}><View style={[s.toast, { backgroundColor: t.ink }]}><Text style={{ color: t.bg, fontSize: 15, fontWeight: FONT.semi }}>{toast}</Text></View></View> : null}
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  tabs: { flexDirection: 'row', marginHorizontal: 16, marginTop: 4, padding: 3, borderRadius: 12, gap: 2 },
  tab: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 9, borderWidth: 1, borderColor: 'transparent', paddingHorizontal: 4 },
  content: { padding: 16, paddingBottom: 120, gap: 16 },
  back: { minHeight: 36, justifyContent: 'center' },
  toastWrap: { position: 'absolute', left: 16, right: 16, bottom: 32, alignItems: 'center' },
  toast: { borderRadius: RADIUS, paddingHorizontal: 18, paddingVertical: 12 },
});
