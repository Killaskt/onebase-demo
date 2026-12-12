// A form block: one input per field kind. Values are text (as the web's form posts them); run(submit-form) validates and
// saves through the shared code, and the screen re-reads the model afterwards (which remounts the form with fresh values).
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { whenHolds } from '../../../js/spec.js';
import { useRun } from './context';
import { FONT, RADIUS, useTheme, type Theme } from './theme';
import type { M } from './types';

const num = (v: unknown, d: number) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
const fmtNum = (n: number) => String(Math.round(n * 1e6) / 1e6);

function Label({ f, t }: { f: M; t: Theme }) {
  return <Text style={[s.label, { color: t.ink2 }]}>{f.label}{f.optional ? '' : ' *'}</Text>;
}

function Chips({ options, value, onPick, t }: { options: string[]; value: string; onPick: (v: string) => void; t: Theme }) {
  return (
    <View style={s.chips}>
      {options.map((o) => {
        const on = o === value;
        return (
          <Pressable key={o} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onPick(o)}
            style={[s.chip, { borderColor: on ? t.accent : t.line, backgroundColor: on ? t.accentSoft : t.card }]}>
            <Text style={{ color: on ? t.accent : t.ink2, fontWeight: on ? FONT.semi : FONT.regular, fontSize: 15 }}>{o}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({ f, value, set, t }: { f: M; value: string; set: (v: string) => void; t: Theme }) {
  const input = { color: t.ink, backgroundColor: t.card, borderColor: t.line };
  const hint = f.placeholder || (f.optional ? 'Optional' : '');
  if (f.kind === 'boolean') {
    return (
      <View style={s.switchRow}>
        <Text style={[s.label, { color: t.ink, marginBottom: 0 }]}>{f.label}</Text>
        <Switch value={value === '1'} onValueChange={(on) => set(on ? '1' : '0')} trackColor={{ true: t.accent, false: t.line }} accessibilityLabel={f.label} />
      </View>
    );
  }
  if (Array.isArray(f.options) && f.options.length) {
    return (
      <View>
        <Label f={f} t={t} />
        <Chips options={f.options.map(String)} value={value} t={t} onPick={(v) => set(f.optional && v === value ? '' : v)} />
      </View>
    );
  }
  if (f.kind === 'number' && f.control === 'rating') {
    const max = Math.max(1, num(f.max, 5));
    const cur = num(value, 0);
    return (
      <View>
        <Label f={f} t={t} />
        <View style={s.chips}>
          {Array.from({ length: max }, (_, i) => i + 1).map((i) => (
            <Pressable key={i} accessibilityLabel={`${i} ${i === 1 ? 'star' : 'stars'}`} onPress={() => set(String(i))} hitSlop={6}>
              <Text style={{ fontSize: 30, color: i <= cur ? t.warn : t.line }}>★</Text>
            </Pressable>
          ))}
        </View>
      </View>
    );
  }
  if (f.kind === 'number' && (f.control === 'stepper' || f.control === 'slider')) {
    const step = f.step && Number(f.step) > 0 ? Number(f.step) : 1;
    const bump = (dir: number) => {
      let n = num(value, num(f.min, 0)) + dir * step;
      if (f.min !== null && n < Number(f.min)) n = Number(f.min);
      if (f.max !== null && n > Number(f.max)) n = Number(f.max);
      set(fmtNum(n));
    };
    return (
      <View>
        <Label f={f} t={t} />
        <View style={s.stepper}>
          <Pressable accessibilityLabel={`${f.label} down`} onPress={() => bump(-1)} style={[s.step, { borderColor: t.line, backgroundColor: t.card }]}><Text style={[s.stepText, { color: t.ink }]}>−</Text></Pressable>
          <TextInput value={value} onChangeText={set} keyboardType={f.whole ? 'number-pad' : 'decimal-pad'} placeholder={hint} placeholderTextColor={t.ink3} accessibilityLabel={f.label} style={[s.input, s.stepInput, input]} />
          <Pressable accessibilityLabel={`${f.label} up`} onPress={() => bump(1)} style={[s.step, { borderColor: t.line, backgroundColor: t.card }]}><Text style={[s.stepText, { color: t.ink }]}>+</Text></Pressable>
        </View>
      </View>
    );
  }
  const kind = f.kind as string;
  const placeholder = kind === 'date' ? 'YYYY-MM-DD' : kind === 'datetime' ? 'YYYY-MM-DD HH:MM' : kind === 'time' ? 'HH:MM' : kind === 'duration' ? 'mm:ss or minutes' : kind === 'tags' ? 'a, b, c' : hint;
  return (
    <View>
      <Label f={f} t={t} />
      <TextInput
        value={value} onChangeText={set} accessibilityLabel={f.label} placeholder={placeholder} placeholderTextColor={t.ink3}
        keyboardType={kind === 'number' ? (f.whole ? 'number-pad' : 'decimal-pad') : 'default'}
        multiline={kind === 'longtext'} autoCapitalize={kind === 'text' || kind === 'longtext' ? 'sentences' : 'none'} autoCorrect={kind === 'text' || kind === 'longtext'}
        style={[s.input, input, kind === 'longtext' && { minHeight: 88, textAlignVertical: 'top' }]}
      />
      {Array.isArray(f.suggestions) && f.suggestions.length > 0 ? <View style={{ marginTop: 6 }}><Chips options={f.suggestions.map(String)} value={value} onPick={set} t={t} /></View> : null}
    </View>
  );
}

export function FormBlock({ model }: { model: M }) {
  const t = useTheme();
  const run = useRun();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries((model.fields as M[]).map((f) => [f.col, f.value ?? ''])));
  const [error, setError] = useState<string | null>(null);
  const kindOf = (col: string) => ((model.fields as M[]).find((f) => f.col === col) || {}).kind;
  const shown = (f: M) => !f.when || whenHolds(f.when, values[f.when.col] ?? '', kindOf(f.when.col));
  const submit = () => {
    const r = run(model.action, { values });
    setError(r.ok ? null : r.message || 'Could not save.');
  };
  return (
    <View style={[s.card, { backgroundColor: t.card, borderColor: t.line }]}>
      {model.title ? <Text style={[s.title, { color: t.ink }]}>{model.title}</Text> : null}
      {model.blocked ? <Text style={{ color: t.ink3, fontSize: 15 }}>{model.blocked}</Text> : (
        <>
          {(model.fields as M[]).filter(shown).map((f) => <Field key={f.col} f={f} t={t} value={values[f.col] ?? ''} set={(v) => setValues((p) => ({ ...p, [f.col]: v }))} />)}
          {error ? <Text accessibilityRole="alert" style={{ color: t.bad, fontSize: 14 }}>{error}</Text> : null}
          <Pressable accessibilityRole="button" onPress={submit} style={({ pressed }) => [s.submit, { backgroundColor: t.accent, opacity: pressed ? 0.85 : 1 }]}>
            <Text style={{ color: t.onAccent, fontSize: 16, fontWeight: FONT.semi }}>{model.submit}</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: RADIUS, padding: 16, gap: 14 },
  title: { fontSize: 17, fontWeight: FONT.semi },
  label: { fontSize: 13, fontWeight: FONT.semi, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, minHeight: 44 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, minHeight: 38, justifyContent: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  step: { width: 44, height: 44, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 22, fontWeight: FONT.semi },
  stepInput: { flex: 1, textAlign: 'center' },
  submit: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
