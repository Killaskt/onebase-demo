// The Workout of slice 4 phase 1b (0.4.1): a child flow (exercises), two refs on sets (workout + exercise), $last, `when`.
//
// How an exercise gets its name when it is started: the `start` action carries it in `set` ({ name: "Bench press" }),
// like any other column value, so one tap on "Bench press" starts a Bench press. (A form on the same slot also works:
// the renderer stamps the child's start column itself when the form is a scope-open form on a child flow.)
export const WORKOUT_1B = {
  name: 'Workout', icon: '🏋️', color: '#2b8a3e', description: 'Exercise cards with sets, a child flow and $last (slice 4c test)', minVersion: '0.4.1',
  needs: [
    { slot: 'workouts', label: 'Workouts', access: 'delete', flow: { start: 'started_at', end: 'ended_at', screen: 'active' },
      columns: [{ key: 'started_at', kind: 'datetime', label: 'Started' }, { key: 'ended_at', kind: 'datetime', label: 'Ended' }] },
    { slot: 'exercises', label: 'Exercises', access: 'delete', flow: { start: 'started_at', end: 'done_at', screen: null },
      columns: [{ key: 'workout', kind: 'ref', to: 'workouts' }, { key: 'name', kind: 'text', label: 'Exercise' }, { key: 'started_at', kind: 'datetime' }, { key: 'done_at', kind: 'datetime', label: 'Done' }] },
    { slot: 'sets', label: 'Sets', access: 'delete',
      columns: [{ key: 'workout', kind: 'ref', to: 'workouts' }, { key: 'exercise', kind: 'ref', to: 'exercises' }, { key: 'weight', kind: 'number', label: 'Weight' }, { key: 'reps', kind: 'number', label: 'Reps' }, { key: 'done', kind: 'boolean', label: 'Done' }, { key: 'at', kind: 'datetime' }] },
  ],
  screens: [
    { id: 'home', title: 'Workouts', blocks: [
      { type: 'button', label: 'Start workout', action: 'start', slot: 'workouts', style: 'primary' },
    ] },
    { id: 'active', title: 'Workout', blocks: [
      { type: 'card', title: 'Workout', subtitle: 'In progress', layout: 'row', children: [
        { type: 'action', label: 'Finish workout', op: 'finish', target: 'workouts', style: 'primary' },
      ] },
      { type: 'stats', slot: 'sets', scope: 'open', items: [{ label: 'Sets', agg: 'count' }, { label: 'Top kg', agg: 'max', col: 'weight' }] },
      { type: 'collection', slot: 'exercises', scope: 'open', title: 'Exercises', empty: 'No exercises yet. Add one below.',
        template: { type: 'card', title: '$row.name', badge: '$row.done_at', layout: 'column', children: [
          { type: 'collection', slot: 'sets', scope: 'parent', sort: { col: 'at', dir: 'asc' }, empty: 'No sets yet',
            template: { type: 'line', children: [
              { type: 'stepper', col: 'weight', label: 'kg', step: 2.5, min: 0, max: 999 },
              { type: 'stepper', col: 'reps', label: 'reps', step: 1, min: 0, max: 99 },
              { type: 'toggle', col: 'done' },
            ] } },
          { type: 'action', label: '+ Set', op: 'insert', target: 'sets', when: { col: 'done_at', op: 'empty' },
            set: { exercise: '$parent', workout: '$open', weight: '$last.weight', reps: '$last.reps', done: 0, at: '$now' }, style: 'secondary' },
          { type: 'action', label: 'Done', op: 'finish', target: 'row', when: { col: 'done_at', op: 'empty' }, style: 'secondary' },
          { type: 'action', label: 'Remove', op: 'delete', target: 'row', style: 'link' },
        ] } },
      { type: 'card', title: 'Add exercise', layout: 'row', children: [
        { type: 'action', label: 'Bench press', op: 'start', target: 'exercises', set: { name: 'Bench press' }, style: 'secondary' },
        { type: 'action', label: 'Squat', op: 'start', target: 'exercises', set: { name: 'Squat' }, style: 'secondary' },
        { type: 'action', label: 'Deadlift', op: 'start', target: 'exercises', set: { name: 'Deadlift' }, style: 'secondary' },
      ] },
    ] },
  ],
};
export const WORKOUT_1B_TABLES = [
  ['workouts', WORKOUT_1B.needs[0].columns],
  ['exercises', WORKOUT_1B.needs[1].columns],
  ['sets', WORKOUT_1B.needs[2].columns],
];
export const workout1bBindings = () => Object.fromEntries(WORKOUT_1B.needs.map((n) => [n.slot, { table: n.slot, access: n.access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }]));
