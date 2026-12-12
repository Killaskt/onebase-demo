// The edit sheet: the form's fields for one row, filled in, with Save and Delete. It only collects text; the screen runs
// update-row / delete-row through perform() (js/render-actions.js) and says what happened. A row other rows hang on asks
// "Delete anyway?" first, as the web does.
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { whenHolds } from '../../../js/spec.js';
import { Field } from './Form';
import { FONT, RADIUS, useTheme } from './theme';
import type { M } from './types';

export type Sheet = { block: string; slot: string; row: number; table: string; label: string; canDelete: boolean; fields: M[] };
/** Each call says how it went: ok closes the sheet; `needsConfirm` (delete only) lists what else would go. */
export type SheetResult = { ok: boolean; message?: string; needsConfirm?: boolean; summary?: string[] };

export function EditSheet({ sheet, onSave, onDelete, onClose }: {
  sheet: Sheet;
  onSave: (values: Record<string, string>) => SheetResult;
  onDelete: (confirm: boolean) => SheetResult;
  onClose: () => void;
}) {
  const t = useTheme();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(sheet.fields.map((f) => [f.col, f.value ?? ''])));
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const kindOf = (col: string) => (sheet.fields.find((f) => f.col === col) || {}).kind;
  const shown = (f: M) => !f.when || whenHolds(f.when, values[f.when.col] ?? '', kindOf(f.when.col));
  const save = () => { const r = onSave(values); if (!r.ok) setError(r.message || 'Could not save.'); };
  const del = (sure: boolean) => {
    const r = onDelete(sure);
    if (r.needsConfirm) { setConfirm(r.summary || []); setError(null); } else if (!r.ok) setError(r.message || 'Could not delete.');
  };
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.scrim}>
        <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.wrap}>
          <View accessibilityViewIsModal style={[s.sheet, { backgroundColor: t.bg, borderColor: t.line }]}>
            <View style={s.grab} />
            <View style={s.head}>
              <Pressable accessibilityRole="button" onPress={onClose} hitSlop={8}><Text style={{ color: t.accent, fontSize: 16 }}>Cancel</Text></Pressable>
              <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 17, fontWeight: FONT.semi }}>Edit entry</Text>
              <View style={{ width: 52 }} />
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
              {confirm ? (
                <View style={[s.box, { backgroundColor: t.card, borderColor: t.line }]}>
                  <Text style={{ color: t.ink, fontSize: 16, fontWeight: FONT.semi }}>Delete this and what is linked to it?</Text>
                  {confirm.map((l) => <Text key={l} style={{ color: t.ink2, fontSize: 15 }}>{l}</Text>)}
                  <Pressable accessibilityRole="button" onPress={() => del(true)} style={[s.btn, { backgroundColor: t.bad }]}><Text style={{ color: t.onAccent, fontSize: 16, fontWeight: FONT.semi }}>Delete anyway</Text></Pressable>
                  <Pressable accessibilityRole="button" onPress={() => setConfirm(null)} style={[s.btn, { backgroundColor: t.card, borderColor: t.line, borderWidth: 1 }]}><Text style={{ color: t.ink, fontSize: 16, fontWeight: FONT.semi }}>Keep it</Text></Pressable>
                </View>
              ) : (
                <>
                  {sheet.fields.filter(shown).map((f) => <Field key={f.col} f={f} t={t} value={values[f.col] ?? ''} set={(v) => setValues((p) => ({ ...p, [f.col]: v }))} />)}
                  {error ? <Text accessibilityRole="alert" style={{ color: t.bad, fontSize: 14 }}>{error}</Text> : null}
                  <Pressable accessibilityRole="button" onPress={save} style={({ pressed }) => [s.btn, { backgroundColor: t.accent, opacity: pressed ? 0.85 : 1 }]}><Text style={{ color: t.onAccent, fontSize: 16, fontWeight: FONT.semi }}>Save</Text></Pressable>
                  {sheet.canDelete ? <Pressable accessibilityRole="button" onPress={() => del(false)} style={s.btn}><Text style={{ color: t.bad, fontSize: 16, fontWeight: FONT.semi }}>Delete</Text></Pressable> : null}
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  wrap: { maxHeight: '90%' },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, paddingBottom: 24 },
  grab: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: 'rgba(128,128,128,0.4)', marginTop: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  body: { padding: 16, gap: 14 },
  box: { borderWidth: 1, borderRadius: RADIUS, padding: 16, gap: 10 },
  btn: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
});
