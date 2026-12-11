// Every spec the Marketplace used to list before 0.18.1, as frozen fixtures for the "old specs are unchanged" tests:
// the five hand-written ones (still exported by js/seed.js) and the 0.5.1-era builds (tests/fixtures/old-gallery.mjs).
import { bowlingScorer, sportsStats, expenseLog, trainingLog, workoutCards } from '../../js/seed.js';
import { OLD_GALLERY } from './old-gallery.mjs';

export const LEGACY = [
  { key: 'bowling', spec: bowlingScorer },
  { key: 'stats', spec: sportsStats },
  { key: 'expenses', spec: expenseLog },
  { key: 'training', spec: trainingLog },
  { key: 'workout-cards', spec: workoutCards },
  ...OLD_GALLERY.map((g) => ({ key: g.key, spec: g.spec })),
];
