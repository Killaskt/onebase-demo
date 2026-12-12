// Draws one model (a block or a toolkit node), whatever its type. A model the phone cannot draw yet, or a block that
// could not reach its table, becomes a small muted card instead of a crash.
import { StyleSheet, Text, View } from 'react-native';
import { ButtonBlock, FilterBlock, ListBlock, SearchBlock, StatsBlock } from './Blocks';
import { ChartBlock } from './Chart';
import { FormBlock } from './Form';
import { BadgeNode, Container, DividerNode, IconNode, NumberNode, RingNode, Section, SpacerNode, TextNode } from './Toolkit';
import { FONT, RADIUS, useTheme } from './theme';
import type { M } from './types';

export function Unsupported({ model }: { model: M }) {
  const t = useTheme();
  const err = model && model.error;
  return (
    <View style={[s.card, { backgroundColor: t.sunk, borderColor: t.line }]} accessibilityLabel={err ? String(err) : 'Not on the phone yet'}>
      <Text style={{ color: t.ink3, fontSize: 14, fontWeight: FONT.semi }}>{err ? 'This block can’t show' : 'Not on the phone yet'}</Text>
      <Text style={{ color: t.ink3, fontSize: 13 }}>{err ? String(err) : `${model && model.type ? `The “${model.type}” block` : 'This block'} still lives on the web.`}</Text>
    </View>
  );
}

/** `saves` changes after each save: it remounts forms so they start from fresh values. */
export function Node({ model, saves = 0 }: { model: M | null; saves?: number }) {
  if (!model) return null;
  const draw = (m: M) => <Node model={m} saves={saves} />;
  if (model.unsupported || model.error) return <Unsupported model={model} />;
  switch (model.type) {
    case 'form': return <FormBlock key={`${model.ref}:${saves}`} model={model} />;
    case 'stats': return <StatsBlock model={model} />;
    case 'filter': return <FilterBlock model={model} />;
    case 'search': return <SearchBlock model={model} />;
    case 'chart': return <ChartBlock model={model} />;
    case 'list': return <ListBlock model={model} />;
    case 'button': return <ButtonBlock model={model} />;
    case 'stack': case 'row': case 'grid': case 'scroller': return <Container model={model} draw={draw} />;
    case 'section': return <Section model={model} draw={draw} />;
    case 'text': return <TextNode model={model} />;
    case 'number': return <NumberNode model={model} />;
    case 'badge': return <BadgeNode model={model} />;
    case 'icon': return <IconNode model={model} />;
    case 'ring': return <RingNode model={model} />;
    case 'divider': return <DividerNode />;
    case 'spacer': return <SpacerNode model={model} />;
    default: return <Unsupported model={{ type: model.type, unsupported: true }} />;
  }
}

const s = StyleSheet.create({ card: { borderWidth: 1, borderRadius: RADIUS, padding: 14, gap: 2 } });
