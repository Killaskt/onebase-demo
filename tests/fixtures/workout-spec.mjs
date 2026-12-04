// The Workout interface of slice 4 phase 1b-ready tests, built ONLY from 1a pieces: a flow, delete access,
// collection (scope open, then scope parent), card, line, stepper, toggle, and the actions
// insert / stamp / delete / finish. No agent prompt or recipe is involved: it is injected straight into the database.
export const WORKOUT = {
  name: 'Workout', icon: '🏋️', color: '#2b8a3e', description: 'Cards, lines and row actions (slice 4b test)', minVersion: '0.4.0',
  needs: [
    { slot: 'workouts', label: 'Workouts', access: 'delete', flow: { start: 'started_at', end: 'ended_at', screen: 'active' },
      columns: [{ key: 'started_at', kind: 'datetime' }, { key: 'ended_at', kind: 'datetime' }] },
    { slot: 'exercises', label: 'Exercises', access: 'delete',
      columns: [{ key: 'workout', kind: 'ref', to: 'workouts' }, { key: 'name', kind: 'text' }, { key: 'done_at', kind: 'datetime' }] },
    { slot: 'sets', label: 'Sets', access: 'delete',
      columns: [{ key: 'exercise', kind: 'ref', to: 'exercises' }, { key: 'reps', kind: 'number' }, { key: 'weight', kind: 'number' }, { key: 'done', kind: 'boolean' }, { key: 'at', kind: 'datetime' }] },
  ],
  screens: [
    { id: 'home', title: 'Workout', blocks: [{ type: 'button', label: 'Start workout', action: 'start', slot: 'workouts', style: 'primary' }] },
    { id: 'active', title: 'Workout', blocks: [
      { type: 'card', title: 'Workout', subtitle: 'In progress', children: [{ type: 'action', label: 'Finish workout', op: 'finish', target: 'workouts', style: 'primary' }] },
      { type: 'collection', slot: 'exercises', scope: 'open', title: 'Exercises', empty: 'No exercises yet. Add one below.',
        template: { type: 'card', title: '$row.name', badge: '$row.done_at', layout: 'column', children: [
          { type: 'collection', slot: 'sets', scope: 'parent', sort: { col: 'at', dir: 'asc' }, empty: 'No sets yet',
            template: { type: 'line', title: '$row.weight', subtitle: 'kg', children: [
              { type: 'stepper', col: 'reps', step: 1, min: 0, max: 99 },
              { type: 'toggle', col: 'done' },
            ] } },
          // Inside the exercise card the enclosing row IS the exercise, so "$parent" (the row the sets' ref points to)
          // and "$row" both resolve to it. The contract's example uses "$parent".
          { type: 'action', label: '+ Set', op: 'insert', target: 'sets', set: { exercise: '$parent', reps: 8, weight: 60, done: 0, at: '$now' }, style: 'secondary' },
          { type: 'action', label: 'Done', op: 'stamp', target: 'row', cols: ['done_at'], style: 'secondary' },
          { type: 'action', label: 'Remove', op: 'delete', target: 'row', style: 'link' },
        ] } },
      { type: 'action', label: '+ Exercise', op: 'insert', target: 'exercises', set: { workout: '$open', name: 'Bench' }, style: 'secondary' },
      { type: 'action', label: '+ Squat', op: 'insert', target: 'exercises', set: { workout: '$open', name: 'Squat' }, style: 'secondary' },
    ] },
  ],
};
export const WORKOUT_TABLES = [
  ['workouts', WORKOUT.needs[0].columns],
  ['exercises', WORKOUT.needs[1].columns],
  ['sets', WORKOUT.needs[2].columns],
];
export const workoutBindings = () => Object.fromEntries(WORKOUT.needs.map((n) => [n.slot, { table: n.slot, access: n.access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }]));
