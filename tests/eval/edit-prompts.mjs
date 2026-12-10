// Edit prompts for the free-tier edit model eval (tests/eval/edit-eval.mjs). Opt-in, never in CI.
// BASES are built once with Sonnet (the real new-app path); every EDIT runs against the same saved base for each model.
//   check(after, base) -> true when the request was done (a simple structural test, not a judgement of taste)
//   allow: removals the prompt asked for ({cols:['slot.key'], screens:[], slots:[], access}); look: true when the look may change
import { screensOf, allBlocks } from '../../js/spec.js';

export const BASES = [
  { slug: 'workout', prompt: 'Build me a workout tracker' },
  { slug: 'spending', prompt: 'track my spending' },
  { slug: 'habits', prompt: 'habit tracker' },
];

const blocks = (s) => allBlocks(s).map((x) => x.block);
const cols = (s, slot) => ((s.needs || []).find((n) => n.slot === slot) || { columns: [] }).columns;
const screenById = (s, id) => screensOf(s).find((x) => x.id === id);
const buttons = (s) => blocks(s).filter((b) => b.type === 'button').map((b) => String(b.label || ''));
const charts = (s, id) => (screenById(s, id)?.blocks || []).filter((b) => b.type === 'chart').length;

export const EDITS = [
  // small
  { id: 'w-reword', base: 'workout', size: 'small', prompt: 'Change the "Start workout" button to say "Begin session".',
    check: (a) => buttons(a).some((l) => /begin session/i.test(l)) && !buttons(a).some((l) => /start workout/i.test(l)) },
  { id: 'w-field', base: 'workout', size: 'small', prompt: 'Add an RPE (how hard it felt, 1 to 10) to each set.',
    check: (a) => cols(a, 'sets').some((c) => /rpe/i.test(c.key + c.label)) },
  { id: 's-sort', base: 'spending', size: 'small', prompt: 'On the history screen, sort the list by amount, biggest first.',
    check: (a) => { const l = (screenById(a, 'history')?.blocks || []).find((b) => b.type === 'list'); return !!l && !!l.sort && l.sort.col === 'amount' && l.sort.dir === 'desc'; } },
  { id: 's-rename', base: 'spending', size: 'small', prompt: 'Rename the note field to Description.', allow: { cols: ['expenses.note'] },
    check: (a) => cols(a, 'expenses').some((c) => /description/i.test(c.key + c.label)) && !cols(a, 'expenses').some((c) => /^note$/i.test(c.label || '')) },
  { id: 'h-dark', base: 'habits', size: 'small', prompt: 'make it darker', look: true,
    check: (a) => a.look && a.look.mood === 'dark' },
  { id: 'h-field', base: 'habits', size: 'small', prompt: 'Add a mood rating from 1 to 5 to each check-in.',
    check: (a) => cols(a, 'checkins').some((c) => /mood|rating/i.test(c.key + c.label)) },
  // medium
  { id: 's-chart', base: 'spending', size: 'medium', prompt: 'On the home screen, add a chart of this month\'s spending by category.',
    check: (a) => charts(a, 'home') > 0 },
  { id: 'w-weekly', base: 'workout', size: 'medium', prompt: 'On the Progress screen add a chart of how many sets I did each week, and a stats block with my best weight.',
    check: (a, b) => charts(a, 'progress') > charts(b, 'progress') && (screenById(a, 'progress')?.blocks || []).some((x) => x.type === 'stats') },
  // structural
  { id: 'w-prs', base: 'workout', size: 'structural', prompt: 'Add a Records screen showing my heaviest set for each exercise, as a new tab.',
    check: (a, b) => screensOf(a).length > screensOf(b).length && (a.tabs || []).length > (b.tabs || []).length },
  { id: 's-budget', base: 'spending', size: 'structural', prompt: 'Add a Budget tab where I set a monthly limit and see how much of it I have spent this month.',
    check: (a, b) => screensOf(a).length > screensOf(b).length && (a.tabs || []).length > (b.tabs || []).length },
  { id: 'h-split', base: 'habits', size: 'structural', prompt: 'Split the check-in form across two screens: first pick the habit and the day, then a second screen for the note.',
    check: (a, b) => screensOf(a).length > screensOf(b).length && screensOf(a).filter((s) => s.blocks.some((x) => x.type === 'form')).length >= 2 },
];
