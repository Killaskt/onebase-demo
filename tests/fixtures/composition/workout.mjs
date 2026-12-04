// Composition fixture (Phase 1b): a workout built from 1a + 1b pieces only. Child flow per exercise, two refs on a
// set, "+ Set" copying $last, Done hidden by `when`, delete with undo. Hand-written, not taken from js/seed.js.
export const WORKOUT = {
  name: 'Workout', icon: '🏋️', color: '#2b8a3e', description: 'Exercise cards with sets (composition fixture)', minVersion: '0.4.1',
  needs: [
    { slot: 'workouts', label: 'Workouts', access: 'delete', flow: { start: 'started_at', end: 'ended_at', screen: 'active' },
      columns: [{ key: 'started_at', kind: 'datetime' }, { key: 'ended_at', kind: 'datetime' }] },
    { slot: 'exercises', label: 'Exercises', access: 'delete', flow: { start: 'started_at', end: 'done_at', screen: null },
      columns: [{ key: 'workout', kind: 'ref', to: 'workouts' }, { key: 'name', kind: 'text' }, { key: 'started_at', kind: 'datetime' }, { key: 'done_at', kind: 'datetime' }] },
    { slot: 'sets', label: 'Sets', access: 'delete',
      columns: [{ key: 'workout', kind: 'ref', to: 'workouts' }, { key: 'exercise', kind: 'ref', to: 'exercises' }, { key: 'weight', kind: 'number' }, { key: 'reps', kind: 'number' }, { key: 'done', kind: 'boolean' }, { key: 'at', kind: 'datetime' }] },
  ],
  screens: [
    { id: 'home', title: 'Workout', blocks: [
      { type: 'button', label: 'Start workout', action: 'start', slot: 'workouts', style: 'primary' },
      { type: 'list', slot: 'workouts', title: 'Past workouts', edit: true, cols: { title: 'started_at', value: 'ended_at' }, sort: { col: 'started_at', dir: 'desc' }, limit: 20, open: 'detail' },
    ] },
    { id: 'active', title: 'Workout', blocks: [
      { type: 'collection', slot: 'exercises', scope: 'open', title: 'Exercises', sort: { col: 'started_at', dir: 'asc' }, empty: 'No exercises yet. Add one below.',
        template: { type: 'card', title: '$row.name', badge: '$row.done_at', children: [
          { type: 'collection', slot: 'sets', scope: 'parent', sort: { col: 'at', dir: 'asc' }, empty: 'No sets yet',
            template: { type: 'line', children: [
              { type: 'stepper', col: 'weight', label: 'weight', step: 2.5, min: 0, max: 999 },
              { type: 'stepper', col: 'reps', label: 'reps', step: 1, min: 0, max: 99 },
              { type: 'toggle', col: 'done' },
            ] } },
          { type: 'action', label: '+ Set', op: 'insert', target: 'sets', style: 'secondary',
            set: { workout: '$open', exercise: '$parent', weight: '$last.weight', reps: '$last.reps', done: 0, at: '$now' } },
          { type: 'action', label: 'Done', op: 'finish', target: 'row', style: 'secondary', when: { col: 'done_at', op: 'empty' } },
          { type: 'action', label: 'Remove', op: 'delete', target: 'row', style: 'link' },
        ] } },
      { type: 'form', slot: 'exercises', scope: 'open', title: 'Add an exercise', submit: 'Add exercise', fields: [
        { col: 'name', label: 'Exercise', placeholder: 'Bench press', suggest: true },
        { col: 'started_at', label: 'Time' },
      ] },
      { type: 'button', label: 'Finish workout', action: 'finish', slot: 'workouts', style: 'primary' },
    ] },
    { id: 'detail', title: 'Workout', blocks: [
      { type: 'stats', slot: 'sets', scope: 'row', items: [{ label: 'Sets', agg: 'count' }, { label: 'Top weight', agg: 'max', col: 'weight' }] },
      { type: 'collection', slot: 'exercises', scope: 'row', sort: { col: 'started_at', dir: 'asc' },
        template: { type: 'card', title: '$row.name', children: [
          { type: 'collection', slot: 'sets', scope: 'parent', sort: { col: 'at', dir: 'asc' }, template: { type: 'line', title: '$row.weight', value: '$row.reps' } },
        ] } },
    ] },
  ],
};
