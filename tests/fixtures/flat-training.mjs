// The flat Training Log from 0.4.0 (before Phase 1b turned it into cards). Kept as a fixture for the
// docked 'Log a set' sheet, which still exists for forms that log into an open flow.
export const FLAT_TRAINING = {
  name: 'Training Log',
  icon: '🏋️',
  color: '#2b8a3e',
  description: 'Start a workout, log sets, see your progress.',
  needs: [
    { slot: 'sessions', label: 'Workout sessions', access: 'delete',
      flow: { start: 'started_at', end: 'ended_at', screen: 'active' },
      columns: [
        { key: 'started_at', kind: 'datetime', label: 'Started' },
        { key: 'ended_at', kind: 'datetime', label: 'Finished' },
        { key: 'notes', kind: 'text', label: 'Notes' },
      ] },
    { slot: 'sets', label: 'Sets', access: 'delete',
      columns: [
        { key: 'session', kind: 'ref', to: 'sessions', label: 'Session' },
        { key: 'at', kind: 'datetime', label: 'Time' },
        { key: 'exercise', kind: 'text', label: 'Exercise' },
        { key: 'reps', kind: 'number', label: 'Reps' },
        { key: 'weight', kind: 'number', label: 'Weight' },
      ] },
  ],
  tabs: [
    { screen: 'home', label: 'Training', icon: '🏋️' },
    { screen: 'history', label: 'History', icon: '🕘' },
    { screen: 'progress', label: 'Progress', icon: '📈' },
  ],
  screens: [
    { id: 'home', title: 'Training', blocks: [
      { type: 'stats', slot: 'sessions', range: { col: 'started_at', period: 'week' }, items: [{ label: 'Workouts this week', agg: 'count' }] },
      { type: 'stats', slot: 'sets', range: { col: 'at', period: 'week' }, items: [{ label: 'Sets this week', agg: 'count' }, { label: 'Best weight this week', agg: 'max', col: 'weight' }] },
      { type: 'button', label: 'Start workout', action: 'start', slot: 'sessions', style: 'primary' },
      { type: 'list', slot: 'sessions', title: 'Recent workouts', cols: { title: 'started_at', subtitle: 'notes' }, sort: { col: 'started_at', dir: 'desc' }, limit: 3, open: 'session_detail' },
    ] },
    { id: 'active', title: 'Workout', blocks: [
      { type: 'form', slot: 'sets', title: 'Log a set', submit: 'Save set', scope: 'open', fields: [
        { col: 'exercise', label: 'Exercise', placeholder: 'Squat', suggest: true },
        { col: 'reps', label: 'Reps', min: 0 },
        { col: 'weight', label: 'Weight', min: 0, step: 0.5 },
        { col: 'at', label: 'Time' },
      ] },
      { type: 'list', slot: 'sets', title: 'This workout', scope: 'open', edit: true, cols: { title: 'exercise', subtitle: 'reps', value: 'weight' }, sort: { col: 'at', dir: 'desc' }, limit: 50 },
      { type: 'button', label: 'Finish workout', action: 'finish', slot: 'sessions', style: 'primary' },
    ] },
    { id: 'history', title: 'History', blocks: [
      { type: 'filter', slot: 'sessions', col: 'started_at', periods: ['week', 'month', 'year', 'all'] },
      { type: 'list', slot: 'sessions', title: 'All workouts', rule: true, edit: true, cols: { title: 'started_at', subtitle: 'notes' }, sort: { col: 'started_at', dir: 'desc' }, limit: 50, open: 'session_detail' },
    ] },
    { id: 'progress', title: 'Progress', blocks: [
      { type: 'filter', slot: 'sets', col: 'at', periods: ['month', 'year', 'all'] },
      { type: 'chart', slot: 'sets', title: 'Weight over time', kind: 'line', x: 'at', y: 'weight' },
      { type: 'chart', slot: 'sets', title: 'Sets by exercise', kind: 'bar', x: 'exercise', groupBy: 'value', agg: 'count' },
    ] },
    { id: 'session_detail', title: 'Workout', blocks: [
      { type: 'stats', slot: 'sets', scope: 'row', items: [{ label: 'Sets', agg: 'count' }, { label: 'Top weight', agg: 'max', col: 'weight' }] },
      { type: 'list', slot: 'sets', title: 'Sets', scope: 'row', edit: true, cols: { title: 'exercise', subtitle: 'reps', value: 'weight' }, sort: { col: 'at', dir: 'asc' }, limit: 100 },
    ] },
  ],
};
