// Toolkit v2 PR A (0.14.0): three hand-written showcase specs that use the new pieces, with the tables and rows they read.
// They are test fixtures (installed by tests/e2e/toolkit-a.spec.mjs and tests/e2e/toolkit-shots.mjs), never part of the
// gallery. Each is { id, spec, tables: [{ name, columns, rows }] } where `rows` are arrays in `columns` order. Dates are
// relative to `today`, so the trends and rings always have a this week / this month and a last one to compare.
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ago = (today, n) => ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() - n));

const col = (key, kind, extra = {}) => ({ key, kind, ...extra });

// (a) "My day": a dashboard. No header, a grid of number tiles with trends, rings over three tables, a sideways scroller.
function myDay(today) {
  const spec = {
    name: 'My day', icon: '🌤️', minVersion: '0.14.0',
    needs: [
      { slot: 'sleep', access: 'read', columns: [col('day', 'date'), col('hours', 'number')] },
      { slot: 'spend', access: 'read', columns: [col('day', 'date'), col('amount', 'number', { format: 'currency' }), col('note', 'text')] },
      { slot: 'moves', access: 'read', columns: [col('day', 'date'), col('minutes', 'number'), col('what', 'text')] },
    ],
    screens: [{
      id: 'home', title: 'My day', header: 'none',
      blocks: [
        { type: 'stack', gap: 'xs', children: [
          { type: 'text', text: 'My day', role: 'display' },
          { type: 'text', text: '$now', role: 'caption' },
        ] },
        { type: 'grid', columns: 2, children: [
          { type: 'number', surface: 'card', label: 'Sleep, this week', unit: 'h', value: { agg: 'avg', of: 'sleep', col: 'hours', range: { col: 'day', period: 'week' } }, trend: { calc: 'trend', agg: 'avg', of: 'sleep', col: 'hours', period: 'week' } },
          { type: 'number', surface: 'card', label: 'Spent, this month', better: 'down', value: { agg: 'sum', of: 'spend', col: 'amount', range: { col: 'day', period: 'month' } }, trend: { calc: 'trend', agg: 'sum', of: 'spend', col: 'amount', period: 'month' } },
          { type: 'number', surface: 'card', label: 'Active minutes', unit: 'min', value: { agg: 'sum', of: 'moves', col: 'minutes', range: { col: 'day', period: 'week' } }, trend: { calc: 'trend', agg: 'sum', of: 'moves', col: 'minutes', period: 'week' } },
          { type: 'number', surface: 'card', label: 'Workouts', value: { agg: 'count', of: 'moves', range: { col: 'day', period: 'week' } }, trend: { calc: 'trend', agg: 'count', of: 'moves', period: 'week' } },
        ] },
        { type: 'section', title: 'Goals', subtitle: 'How far along you are', children: [
          { type: 'grid', columns: 3, children: [
            { type: 'ring', label: 'Sleep', unit: 'h', size: 'md', value: { agg: 'latest', of: 'sleep', col: 'hours' }, goal: 8 },
            { type: 'ring', label: 'Spend', size: 'md', value: { agg: 'sum', of: 'spend', col: 'amount', range: { col: 'day', period: 'month' } }, goal: 400 },
            { type: 'ring', label: 'Move', unit: 'min', size: 'md', value: { agg: 'sum', of: 'moves', col: 'minutes', range: { col: 'day', period: 'week' } }, goal: 150 },
          ] },
        ] },
        { type: 'section', title: 'Latest spending', collapsible: true, children: [
          { type: 'collection', slot: 'spend', layout: 'scroller', limit: 8, sort: { col: 'day', dir: 'desc' }, template: { type: 'stack', surface: 'card', gap: 'xs', children: [
            { type: 'text', text: '$row.note', role: 'caption' },
            { type: 'number', value: '$row.amount', size: 'md' },
          ] } },
        ] },
      ],
    }],
  };
  const sleep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((i) => [ago(today, i), [7.5, 6.5, 8.2, 7, 6.8, 7.4, 8, 6.2, 6.9, 7.1, 6.4, 7.7, 6.6, 7.2][i]]);
  const spend = [[0, 18.5, 'Lunch'], [1, 42, 'Groceries'], [3, 12.75, 'Coffee beans'], [5, 60, 'Gym'], [8, 25, 'Books'], [11, 33.4, 'Train'], [20, 90, 'Shoes'], [32, 120, 'Rent share']].map(([n, a, t]) => [ago(today, n), a, t]);
  const moves = [[0, 40, 'Run'], [2, 30, 'Yoga'], [4, 55, 'Cycle'], [8, 45, 'Swim'], [10, 35, 'Run']].map(([n, m, w]) => [ago(today, n), m, w]);
  return { id: 'tk-myday', spec, tables: [
    { name: 'tk_sleep', columns: spec.needs[0].columns, rows: sleep },
    { name: 'tk_spend', columns: spec.needs[1].columns, rows: spend },
    { name: 'tk_moves', columns: spec.needs[2].columns, rows: moves },
  ], bindings: { sleep: 'tk_sleep', spend: 'tk_spend', moves: 'tk_moves' } };
}

// (b) "Journal": long entries with tags. A tag filter and a search in a stack, a list with a one-line preview, a form with
// a chip input and a textarea, and a reading screen that shows entries in full.
function journal(today) {
  const spec = {
    name: 'Journal', icon: '📓', minVersion: '0.14.0',
    needs: [
      { slot: 'entries', access: 'write', columns: [col('day', 'date'), col('title', 'text'), col('body', 'longtext'), col('tags', 'tags')] },
    ],
    tabs: [{ screen: 'home', label: 'Entries', icon: '📓' }, { screen: 'read', label: 'Read', icon: '📖' }],
    screens: [
      { id: 'home', title: 'Journal', header: 'compact', blocks: [
        { type: 'stack', gap: 'sm', children: [
          { type: 'search', slot: 'entries', cols: ['title', 'body', 'tags'], placeholder: 'Search entries' },
          { type: 'filter', slot: 'entries', col: 'tags' },
        ] },
        { type: 'list', slot: 'entries', title: 'Entries', cols: { title: 'title', subtitle: 'body', value: 'day' }, sort: { col: 'day', dir: 'desc' }, edit: true },
        { type: 'button', label: 'New entry', to: 'write', style: 'primary' },
      ] },
      { id: 'write', title: 'New entry', blocks: [
        { type: 'form', slot: 'entries', submit: 'Save entry', then: 'home', fields: [{ col: 'day' }, { col: 'title' }, { col: 'body', label: 'Entry' }, { col: 'tags', optional: true }] },
      ] },
      { id: 'read', title: 'Read', header: 'compact', blocks: [
        { type: 'collection', slot: 'entries', sort: { col: 'day', dir: 'desc' }, limit: 10, template: { type: 'stack', surface: 'card', gap: 'sm', children: [
          { type: 'row', children: [
            { type: 'text', text: '$row.title', role: 'title', width: 3 },
            { type: 'text', text: '$row.day', role: 'caption', width: 'fit', tone: 'muted' },
          ] },
          { type: 'text', text: '$row.body' },
          { type: 'badge', value: '$row.tags', tone: 'accent' },
        ] } },
      ] },
    ],
  };
  const rows = [
    [0, 'A slow morning', 'Woke before the alarm and made coffee.\nNo phone until nine.\n\nWalked to the market and bought far too many plums.', ['home', 'slow']],
    [1, 'Project check-in', 'Shipped the first version of the plan. Still unsure about the second half of the year.\n\nNeed to talk to Sam about scope.', ['work']],
    [2, 'Long run', 'Ten kilometres along the river. Legs heavy at first, then it clicked around the fifth.', ['health', 'run']],
    [4, 'Dinner with family', 'Mum made the soup again. We talked about the trip in spring.', ['home', 'family']],
    [6, 'Reading notes', 'Finished the chapter on habits: small changes, tracked daily, beat big plans.', ['work', 'slow']],
    [9, 'Rest day', 'Did nothing on purpose.', ['health']],
  ].map(([n, t, b, tags]) => [ago(today, n), t, b, JSON.stringify(tags)]);
  return { id: 'tk-journal', spec, tables: [{ name: 'tk_entries', columns: spec.needs[0].columns, rows }], bindings: { entries: 'tk_entries' } };
}

// (c) "Budget": a hero header with the month's total and its trend, a row of rings by bucket (one is over its goal),
// sections (one collapsible) and a grid of tiles.
function budget(today) {
  const month = (n) => ({ agg: 'sum', of: 'spend', col: 'amount', range: { col: 'day', period: 'month' }, where: [{ col: 'bucket', op: 'eq', value: n }] });
  const spec = {
    name: 'Budget', icon: '💰', minVersion: '0.14.0',
    needs: [
      { slot: 'spend', access: 'write', columns: [col('day', 'date'), col('amount', 'number', { format: 'currency' }), col('note', 'text'), col('bucket', 'choice', { options: ['Needs', 'Wants', 'Savings'] })] },
    ],
    screens: [{
      id: 'home', title: 'Budget', header: 'hero',
      hero: { type: 'number', size: 'xl', better: 'down', label: 'Spent this month', format: 'currency', value: { agg: 'sum', of: 'spend', col: 'amount', range: { col: 'day', period: 'month' } }, trend: { calc: 'trend', agg: 'sum', of: 'spend', col: 'amount', period: 'month' } },
      blocks: [
        { type: 'section', title: 'Buckets', subtitle: 'This month against the plan', children: [
          { type: 'row', gap: 'sm', children: [
            { type: 'ring', label: 'Needs', size: 'md', value: month('Needs'), goal: 1200 },
            { type: 'ring', label: 'Wants', size: 'md', value: month('Wants'), goal: 300 },
            { type: 'ring', label: 'Savings', size: 'md', value: month('Savings'), goal: 500 },
          ] },
        ] },
        { type: 'section', title: 'Numbers', children: [
          { type: 'grid', columns: 2, children: [
            { type: 'number', surface: 'sunk', label: 'Biggest spend', value: { agg: 'max', of: 'spend', col: 'amount', range: { col: 'day', period: 'month' } } },
            { type: 'number', surface: 'sunk', label: 'Average spend', value: { agg: 'avg', of: 'spend', col: 'amount', range: { col: 'day', period: 'month' } } },
          ] },
          { type: 'divider' },
          { type: 'text', text: 'Rings turn amber when a bucket goes over its plan.', role: 'caption' },
        ] },
        { type: 'section', title: 'Recent spending', collapsible: true, action: { type: 'button', label: 'Add', to: 'add', style: 'primary' }, children: [
          { type: 'list', slot: 'spend', cols: { title: 'note', subtitle: 'bucket', value: 'amount' }, sort: { col: 'day', dir: 'desc' }, limit: 6 },
        ] },
      ],
    }, {
      id: 'add', title: 'Add spending', blocks: [
        { type: 'form', slot: 'spend', submit: 'Save', then: 'home', fields: [{ col: 'day' }, { col: 'amount' }, { col: 'note' }, { col: 'bucket' }] },
      ] }],
  };
  const spend = [
    [0, 64.2, 'Groceries', 'Needs'], [1, 1100, 'Rent', 'Needs'], [2, 35, 'Phone', 'Needs'], [3, 140, 'Concert', 'Wants'],
    [5, 90, 'New shoes', 'Wants'], [6, 24.5, 'Takeaway', 'Wants'], [7, 400, 'Savings pot', 'Savings'], [9, 52, 'Transport', 'Needs'],
  ].map(([n, a, t, b]) => [ago(today, n), a, t, b]);
  // Last month's rows too, so the hero trend has something to compare with.
  const prev = new Date(today.getFullYear(), today.getMonth() - 1, 12);
  spend.push([ymd(prev), 900, 'Rent', 'Needs'], [ymd(prev), 120, 'Dinner out', 'Wants'], [ymd(prev), 300, 'Savings pot', 'Savings']);
  return { id: 'tk-budget', spec, tables: [{ name: 'tk_budget', columns: spec.needs[0].columns, rows: spend }], bindings: { spend: 'tk_budget' } };
}


// ---- PR B (0.15.0): the data-shaped pieces ----
const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// (d) Habit squares: a matrix of habits by weekday, one tap ticks or unticks; a heatmap of the whole history.
function habits(today) {
  const spec = {
    name: 'Habits', icon: '✅', minVersion: '0.15.0', look: { hue: 160, mood: 'calm', surface: 'sheet', shape: 'soft', density: 'roomy' },
    needs: [{ slot: 'ticks', access: 'write', columns: [col('habit', 'choice', { options: ['Read', 'Walk', 'Water', 'Stretch'] }), col('day', 'date')] }],
    screens: [{ id: 'home', title: 'Habits', header: 'compact', blocks: [
      { type: 'matrix', slot: 'ticks', x: { col: 'day', by: 'weekday' }, y: { col: 'habit', by: 'options' }, add: 'toggle', cell: { type: 'text', text: '✓', role: 'title' }, today: true, nav: true },
      { type: 'section', title: 'Last 12 weeks', children: [{ type: 'heatmap', of: 'ticks', col: 'day', weeks: 12 }] },
    ] }],
  };
  const rows = [];
  for (let n = 0; n < 60; n++) for (const [i, h] of ['Read', 'Walk', 'Water', 'Stretch'].entries()) if ((n * 7 + i * 3) % (i + 2) === 0) rows.push([h, ago(today, n)]);
  return { id: 'tk-habits', spec, tables: [{ name: 'tk_ticks', columns: spec.needs[0].columns, rows }], bindings: { ticks: 'tk_ticks' } };
}

// (e) Job hunt: a board by stage, move buttons on every card, a form to add.
function jobs(today) {
  const stages = ['Wishlist', 'Applied', 'Interview', 'Offer'];
  const spec = {
    name: 'Job hunt', icon: '💼', minVersion: '0.15.0',
    needs: [{ slot: 'jobs', access: 'write', columns: [col('company', 'text'), col('role', 'text'), col('stage', 'choice', { options: stages }), col('applied', 'date')] }],
    screens: [
      { id: 'home', title: 'Job hunt', header: 'compact', blocks: [
        { type: 'board', slot: 'jobs', col: 'stage', move: true, template: { type: 'stack', gap: 'xs', children: [
          { type: 'text', text: '$row.company', role: 'title' },
          { type: 'text', text: '$row.role', role: 'caption', tone: 'muted' },
        ] } },
        { type: 'button', label: 'Add a job', to: 'add', style: 'primary' },
      ] },
      { id: 'add', title: 'Add a job', blocks: [{ type: 'form', slot: 'jobs', submit: 'Save job', then: 'home', fields: [{ col: 'company' }, { col: 'role' }, { col: 'stage' }, { col: 'applied', optional: true }] }] },
    ],
  };
  const rows = [['Acme', 'Designer', 'Wishlist', 1], ['Brightly', 'Product lead', 'Applied', 5], ['Cobalt', 'Engineer', 'Applied', 8], ['Delta', 'Researcher', 'Interview', 12], ['Ember', 'Writer', 'Offer', 20]].map(([c, r, st, n]) => [c, r, st, ago(today, n)]);
  return { id: 'tk-jobs', spec, tables: [{ name: 'tk_jobs', columns: spec.needs[0].columns, rows }], bindings: { jobs: 'tk_jobs' } };
}

// (f) Timetable: weekday and time-of-day columns, a matrix by weekday and hour.
function timetable() {
  const spec = {
    name: 'Timetable', icon: '🗓️', minVersion: '0.15.0',
    needs: [{ slot: 'lessons', access: 'write', columns: [col('dow', 'weekday'), col('at', 'time'), col('what', 'text')] }],
    screens: [{ id: 'home', title: 'Timetable', header: 'compact', blocks: [
      { type: 'matrix', slot: 'lessons', x: { col: 'dow', by: 'weekday' }, y: { col: 'at', by: 'hour', from: 8, to: 14 }, cell: { type: 'text', text: '$row.what', role: 'caption' }, add: true },
    ] }],
  };
  const rows = [[1, '09:00', 'Maths'], [1, '11:00', 'Art'], [2, '09:30', 'Science'], [3, '08:00', 'PE'], [3, '13:00', 'Music'], [4, '10:00', 'French'], [5, '12:00', 'Club']];
  return { id: 'tk-timetable', spec, tables: [{ name: 'tk_lessons', columns: spec.needs[0].columns, rows }], bindings: { lessons: 'tk_lessons' } };
}

// (g) Plans: a month calendar with a day panel and an add button.
function plans(today) {
  const spec = {
    name: 'Plans', icon: '📅', minVersion: '0.15.0',
    needs: [{ slot: 'plans', access: 'write', columns: [col('day', 'date'), col('title', 'text'), col('at', 'time')] }],
    screens: [{ id: 'home', title: 'Plans', header: 'compact', blocks: [{ type: 'calendar', slot: 'plans', col: 'day', add: true, mark: 'dot' }] }],
  };
  const rows = [[0, 'Dentist', '09:00'], [0, 'Call Sam', '15:30'], [2, 'Lunch out', '12:30'], [5, 'Pottery', '18:00'], [-3, 'Review', '10:00']].map(([n, t, a]) => [ago(today, -n), t, a]);
  return { id: 'tk-plans', spec, tables: [{ name: 'tk_plans', columns: spec.needs[0].columns, rows }], bindings: { plans: 'tk_plans' } };
}

// (h) Trends: heatmap and sparkline tiles side by side.
function trends(today) {
  const spec = {
    name: 'Trends', icon: '📈', minVersion: '0.15.0', look: { hue: 25, mood: 'calm', surface: 'sheet', shape: 'soft', density: 'roomy' },
    needs: [{ slot: 'runs', access: 'read', columns: [col('day', 'date'), col('km', 'number')] }],
    screens: [{ id: 'home', title: 'Trends', header: 'compact', blocks: [
      { type: 'grid', columns: 2, children: [
        { type: 'number', surface: 'card', label: 'Km, this month', unit: 'km', value: { agg: 'sum', of: 'runs', col: 'km', range: { col: 'day', period: 'month' } } },
        { type: 'stack', surface: 'card', gap: 'xs', children: [{ type: 'text', text: 'Last 30 days', role: 'caption' }, { type: 'sparkline', of: 'runs', x: 'day', y: 'km', agg: 'sum', bucket: 'day' }] },
      ] },
      { type: 'section', title: 'Every run', children: [{ type: 'heatmap', of: 'runs', col: 'day', weeks: 16, value: { agg: 'sum', col: 'km' } }] },
    ] }],
  };
  const rows = [];
  for (let n = 0; n < 100; n += 1) if (n % 3 !== 1) rows.push([ago(today, n), 3 + ((n * 7) % 9)]);
  return { id: 'tk-trends', spec, tables: [{ name: 'tk_runs', columns: spec.needs[0].columns, rows }], bindings: { runs: 'tk_runs' } };
}

// ---- PR B stage 2 (0.15.0): update action, sort by value, derived values, sheet screens, backlinks, goal chart ----

// (i) Garden: plants sorted by when they are next due, a "Watered" update action with Undo, and the add form as a sheet.
function garden(today) {
  const spec = {
    name: 'Garden', icon: '🪴', minVersion: '0.15.0',
    needs: [{ slot: 'plants', access: 'write', columns: [col('name', 'text'), col('last', 'date'), col('every', 'number', { whole: true }), col('note', 'text', { optional: true })] }],
    screens: [
      { id: 'home', title: 'Garden', header: 'compact', blocks: [
        { type: 'collection', slot: 'plants', gap: 'sm', sort: { by: { calc: 'days_left', to: { calc: 'next_due', from: 'last', every: 'every' } }, dir: 'asc' }, empty: 'No plants yet', template: { type: 'card', title: '$row.name', children: [
          { type: 'text', text: 'Every $row.every days', role: 'caption', tone: 'muted' },
          { type: 'row', children: [
            { type: 'number', label: 'Days to water', value: { calc: 'days_left', to: { calc: 'next_due', from: 'last', every: 'every' } } },
            { type: 'badge', value: { calc: 'next_due', from: 'last', every: 'every' } },
          ] },
          { type: 'action', label: 'Watered', op: 'update', target: 'row', set: { last: '$now' }, style: 'secondary' },
        ] } },
        { type: 'button', label: 'Add a plant', to: 'add', style: 'primary' },
      ] },
      { id: 'add', title: 'New plant', present: 'sheet', blocks: [{ type: 'form', slot: 'plants', submit: 'Add plant', then: 'home', fields: [{ col: 'name' }, { col: 'last' }, { col: 'every' }] }] },
    ],
  };
  const rows = [['Fern', 4, 5], ['Cactus', 12, 21], ['Mint', 9, 3], ['Ivy', 2, 7]].map(([n, ago_, ev]) => [n, ago(today, ago_), ev, null]);
  return { id: 'tk-garden', spec, tables: [{ name: 'tk_plants', columns: spec.needs[0].columns, rows }], bindings: { plants: 'tk_plants' } };
}

// (j) Notes: each note lists the entries that mention it (backlinks).
function notes(today) {
  const spec = {
    name: 'Notes', icon: '📝', minVersion: '0.15.0', look: { hue: 270, mood: 'calm', surface: 'cards', shape: 'soft', density: 'roomy' },
    needs: [
      { slot: 'notes', access: 'write', columns: [col('title', 'text'), col('body', 'longtext', { optional: true })] },
      { slot: 'entries', access: 'write', columns: [col('note', 'ref', { to: 'notes' }), col('line', 'text'), col('day', 'date')] },
    ],
    screens: [{ id: 'home', title: 'Notes', header: 'compact', blocks: [
      { type: 'collection', slot: 'notes', gap: 'md', template: { type: 'stack', surface: 'card', gap: 'sm', children: [
        { type: 'text', text: '$row.title', role: 'title' },
        { type: 'backlinks', of: 'entries', ref: 'note', limit: 3, empty: 'Not mentioned yet', template: { type: 'text', text: '$row.line', role: 'caption' } },
      ] } },
    ] }],
  };
  const notesRows = [['Marathon plan', null], ['Book ideas', null], ['Garden', null]];
  const entries = [[1, 'Long run, 18 km', 1], [1, 'Rest day', 2], [1, 'Bought shoes', 4], [1, 'Easy 5 km', 6], [2, 'Idea: a lighthouse keeper', 3]].map(([n, l, a]) => [n, l, ago(today, a)]);
  return { id: 'tk-notes', spec, tables: [
    { name: 'tk_notes', columns: spec.needs[0].columns, rows: notesRows },
    { name: 'tk_entries', columns: spec.needs[1].columns, rows: entries },
  ], bindings: { notes: 'tk_notes', entries: 'tk_entries' } };
}

// (k) Weight goal: a line with a goal line and a dashed projection to a date; "to go" (left) and a ratio.
function weightGoal(today) {
  const target = ymd(new Date(today.getFullYear(), today.getMonth() + 3, today.getDate()));
  const spec = {
    name: 'Weight goal', icon: '⚖️', minVersion: '0.15.0', look: { hue: 200, mood: 'calm', surface: 'sheet', shape: 'soft', density: 'roomy' },
    needs: [{ slot: 'weights', access: 'write', columns: [col('day', 'date'), col('kg', 'number')] }],
    screens: [{ id: 'home', title: 'Weight goal', header: 'compact', blocks: [
      { type: 'grid', columns: 2, children: [
        { type: 'number', surface: 'card', label: 'Now', unit: 'kg', value: { agg: 'latest', of: 'weights', col: 'kg' } },
        { type: 'number', surface: 'card', label: 'To go', unit: 'kg', value: { calc: 'left', limit: { agg: 'latest', of: 'weights', col: 'kg' }, used: 70 } },
        { type: 'number', surface: 'card', label: 'Logged', value: { calc: 'ratio', a: { agg: 'count', of: 'weights' }, b: 40 }, format: 'percent' },
        { type: 'number', surface: 'card', label: 'On this path', unit: 'kg', value: { calc: 'projection', of: 'weights', x: 'day', y: 'kg', goal: 70, by: target } },
      ] },
      { type: 'chart', slot: 'weights', kind: 'line', x: 'day', y: 'kg', title: 'Weight', goal: 70, projection: true, by: target },
    ] }],
  };
  const rows = [];
  for (let n = 0; n < 8; n += 1) rows.push([ago(today, 49 - n * 7), Math.round((84 - n * 0.9 + ((n * 5) % 3) * 0.2) * 10) / 10]);
  return { id: 'tk-weight', spec, tables: [{ name: 'tk_weights', columns: spec.needs[0].columns, rows }], bindings: { weights: 'tk_weights' } };
}

// ---- PR C (0.16.0): routines (start + copy), a pager of summary cards, an insight, open another app ----

// (l) Routines: each routine card lists its items; "Start" starts a workout and copies the items into it as exercises.
function routines() {
  const spec = {
    name: 'Routines', icon: '🏋️', minVersion: '0.16.0', look: { hue: 150, mood: 'calm', surface: 'cards', shape: 'soft', density: 'roomy' },
    needs: [
      { slot: 'routines', label: 'Routines', access: 'write', columns: [col('name', 'text')] },
      { slot: 'items', label: 'Routine items', access: 'write', columns: [col('routine', 'ref', { to: 'routines' }), col('name', 'text'), col('weight', 'number'), col('reps', 'number', { whole: true })] },
      { slot: 'workouts', label: 'Workouts', access: 'write', flow: { start: 'started_at', end: 'done_at', screen: 'active' }, columns: [col('started_at', 'datetime'), col('done_at', 'datetime', { optional: true }), col('routine', 'ref', { to: 'routines', optional: true })] },
      { slot: 'exercises', label: 'Exercises', access: 'write', columns: [col('workout', 'ref', { to: 'workouts' }), col('name', 'text'), col('weight', 'number'), col('reps', 'number', { whole: true }), col('done', 'boolean')] },
    ],
    screens: [
      { id: 'home', title: 'Routines', header: 'compact', blocks: [
        { type: 'collection', slot: 'routines', gap: 'md', empty: 'No routines yet', template: { type: 'card', title: '$row.name', children: [
          { type: 'collection', slot: 'items', scope: 'parent', empty: 'No items', template: { type: 'line', title: '$row.name', value: '$row.reps' } },
          { type: 'action', label: 'Start', op: 'start', target: 'workouts', set: { routine: '$row' }, copy: { from: 'items', to: 'exercises', set: { name: '$src.name', weight: '$src.weight', reps: '$src.reps', done: 0 } }, style: 'primary' },
          { type: 'action', label: '+ Item', op: 'insert', target: 'items', set: { routine: '$row', name: 'New exercise', weight: 0, reps: 8 }, style: 'secondary' },
        ] } },
        { type: 'form', slot: 'routines', submit: 'Add routine', fields: [{ col: 'name' }] },
      ] },
      { id: 'active', title: 'Workout', blocks: [
        { type: 'collection', slot: 'exercises', scope: 'open', empty: 'Nothing to do', template: { type: 'card', title: '$row.name', children: [
          { type: 'line', children: [{ type: 'stepper', col: 'weight', label: 'kg', step: 2.5, min: 0, max: 999 }, { type: 'stepper', col: 'reps', label: 'reps', step: 1, min: 0, max: 99 }, { type: 'toggle', col: 'done' }] },
        ] } },
        { type: 'card', title: 'Add one', layout: 'row', children: [
          { type: 'action', label: '+ Exercise', op: 'insert', target: 'exercises', set: { workout: '$open', name: 'Extra', weight: 0, reps: 8, done: 0 }, style: 'secondary' },
        ] },
        { type: 'action', label: 'Finish workout', op: 'finish', target: 'workouts', style: 'primary' },
      ] },
    ],
  };
  const routinesRows = [['Push day'], ['Pull day']];
  const items = [[1, 'Bench press', 60, 8], [1, 'Overhead press', 40, 8], [1, 'Dips', 0, 12], [2, 'Row', 55, 10], [2, 'Pull-ups', 0, 6]];
  const workouts = [['2026-01-02T10:00', '2026-01-02T11:00', 1]];
  const exercises = [[1, 'Bench press', 57.5, 8, 1]];
  return { id: 'tk-routines', spec, tables: [
    { name: 'tk_routines', columns: spec.needs[0].columns, rows: routinesRows },
    { name: 'tk_items', columns: spec.needs[1].columns, rows: items },
    { name: 'tk_workouts', columns: spec.needs[2].columns, rows: workouts },
    { name: 'tk_exercises', columns: spec.needs[3].columns, rows: exercises },
  ], bindings: { routines: 'tk_routines', items: 'tk_items', workouts: 'tk_workouts', exercises: 'tk_exercises' } };
}

// (m) Week at a glance: a pager of three summary cards (sleep, money, moving) over read-only tables.
function weekPager(today) {
  const spec = {
    name: 'Week at a glance', icon: '🗓️', minVersion: '0.16.0', look: { hue: 220, mood: 'calm', surface: 'cards', shape: 'soft', density: 'roomy' },
    needs: [
      { slot: 'sleep', access: 'read', columns: [col('day', 'date'), col('hours', 'number')] },
      { slot: 'spend', access: 'read', columns: [col('day', 'date'), col('amount', 'number', { format: 'currency' })] },
      { slot: 'moves', access: 'read', columns: [col('day', 'date'), col('minutes', 'number')] },
    ],
    screens: [{ id: 'home', title: 'Week at a glance', header: 'compact', blocks: [
      { type: 'pager', pages: [
        { label: 'Sleep', children: [{ type: 'stack', surface: 'card', gap: 'md', children: [
          { type: 'number', label: 'Sleep, this week', unit: 'h', size: 'xl', value: { agg: 'avg', of: 'sleep', col: 'hours', range: { col: 'day', period: 'week' } }, trend: { calc: 'trend', agg: 'avg', of: 'sleep', col: 'hours', period: 'week' } },
          { type: 'sparkline', of: 'sleep', x: 'day', y: 'hours', agg: 'avg', bucket: 'day' },
          { type: 'ring', label: 'Last night', unit: 'h', size: 'md', value: { agg: 'latest', of: 'sleep', col: 'hours' }, goal: 8 },
        ] }] },
        { label: 'Money', children: [{ type: 'stack', surface: 'card', gap: 'md', children: [
          { type: 'number', label: 'Spent, this month', size: 'xl', better: 'down', value: { agg: 'sum', of: 'spend', col: 'amount', range: { col: 'day', period: 'month' } }, trend: { calc: 'trend', agg: 'sum', of: 'spend', col: 'amount', period: 'month' } },
          { type: 'ring', label: 'Of 400', size: 'md', value: { agg: 'sum', of: 'spend', col: 'amount', range: { col: 'day', period: 'month' } }, goal: 400 },
        ] }] },
        { label: 'Moving', children: [{ type: 'stack', surface: 'card', gap: 'md', children: [
          { type: 'number', label: 'Active minutes, this week', unit: 'min', size: 'xl', value: { agg: 'sum', of: 'moves', col: 'minutes', range: { col: 'day', period: 'week' } }, trend: { calc: 'trend', agg: 'sum', of: 'moves', col: 'minutes', period: 'week' } },
          { type: 'heatmap', of: 'moves', col: 'day', weeks: 8 },
        ] }] },
      ] },
      { type: 'text', text: 'Swipe, or use the dots, to see the next card.', role: 'caption', tone: 'muted' },
    ] }],
  };
  const sleep = [...Array(28).keys()].map((i) => [ago(today, i), [7.5, 6.5, 8.2, 7, 6.8, 7.4, 8, 6.2, 6.9, 7.1, 6.4, 7.7, 6.6, 7.2][i % 14]]);
  const spend = [[0, 18.5], [1, 42], [3, 12.75], [5, 60], [8, 25], [11, 33.4], [20, 90], [32, 120]].map(([n, a]) => [ago(today, n), a]);
  const moves = [[0, 40], [2, 30], [4, 55], [8, 45], [10, 35], [14, 50], [15, 20], [21, 60], [27, 25], [33, 45]].map(([n, m]) => [ago(today, n), m]);
  return { id: 'tk-pager', spec, tables: [
    { name: 'pg_sleep', columns: spec.needs[0].columns, rows: sleep },
    { name: 'pg_spend', columns: spec.needs[1].columns, rows: spend },
    { name: 'pg_moves', columns: spec.needs[2].columns, rows: moves },
  ], bindings: { sleep: 'pg_sleep', spend: 'pg_spend', moves: 'pg_moves' } };
}

// (n) Coffee and sleep: an insight that compares two tables over time (sleep the day after), and one that has too little data.
function coffeeSleep(today) {
  const spec = {
    name: 'Coffee and sleep', icon: '☕', minVersion: '0.16.0', look: { hue: 30, mood: 'calm', surface: 'cards', shape: 'soft', density: 'roomy' },
    needs: [
      { slot: 'coffee', label: 'Coffee', access: 'write', columns: [col('day', 'date'), col('cups', 'number', { whole: true })] },
      { slot: 'sleep', label: 'Sleep', access: 'write', columns: [col('day', 'date'), col('hours', 'number')] },
      { slot: 'mood', label: 'Mood', access: 'write', columns: [col('day', 'date'), col('score', 'number', { whole: true })] },
    ],
    screens: [{ id: 'home', title: 'Coffee and sleep', header: 'compact', blocks: [
      { type: 'insight', title: 'Coffee and the next night', a: { of: 'coffee', date: 'day', col: 'cups', agg: 'sum', label: 'cups of coffee' }, b: { of: 'sleep', date: 'day', col: 'hours', agg: 'avg', label: 'sleep' }, lag: 1 },
      { type: 'insight', title: 'Coffee and mood', a: { of: 'coffee', date: 'day', col: 'cups', agg: 'sum', label: 'cups of coffee' }, b: { of: 'mood', date: 'day', col: 'score', agg: 'avg', label: 'mood' } },
      { type: 'form', slot: 'coffee', submit: 'Log coffee', fields: [{ col: 'day' }, { col: 'cups' }] },
    ] }],
  };
  const cups = [2, 4, 1, 3, 0, 2, 5, 1, 3, 2, 4, 0, 1, 3, 2, 5, 1, 2, 4, 3, 0, 2, 1, 4, 3, 2, 5, 1, 0, 3];
  const coffee = cups.map((c, i) => [ago(today, 31 - i), c]);
  const sleep = cups.map((_, i) => [ago(today, 30 - i), Math.round((8.4 - cups[i] * 0.45 + (((i * 7) % 5) - 2) * 0.1) * 10) / 10]);
  const mood = [[2, 4], [1, 3], [0, 4]].map(([n, v]) => [ago(today, n), v]);
  return { id: 'tk-insight', spec, tables: [
    { name: 'tk_coffee', columns: spec.needs[0].columns, rows: coffee },
    { name: 'tk_csleep', columns: spec.needs[1].columns, rows: sleep },
    { name: 'tk_mood', columns: spec.needs[2].columns, rows: mood },
  ], bindings: { coffee: 'tk_coffee', sleep: 'tk_csleep', mood: 'tk_mood' } };
}

// (o) Move log: the app that fills the moves table (a list and a form), the owner the hub opens.
function moveLog(today) {
  const spec = {
    name: 'Move log', icon: '🏃', minVersion: '0.14.0',
    needs: [{ slot: 'moves', label: 'Moves', access: 'write', columns: [col('day', 'date'), col('minutes', 'number', { whole: true }), col('what', 'text')] }],
    screens: [{ id: 'home', title: 'Move log', blocks: [
      { type: 'form', slot: 'moves', submit: 'Log it', fields: [{ col: 'what' }, { col: 'minutes' }, { col: 'day' }] },
      { type: 'list', slot: 'moves', title: 'Recent', cols: { title: 'what', subtitle: 'day', value: 'minutes' }, sort: { col: 'day', dir: 'desc' }, limit: 20, edit: true },
    ] }],
  };
  const rows = [[0, 40, 'Run'], [2, 30, 'Yoga'], [4, 55, 'Cycle'], [8, 45, 'Swim']].map(([n, m, w]) => [ago(today, n), m, w]);
  return { id: 'tk-moves', spec, tables: [{ name: 'tk_moves', columns: spec.needs[0].columns, rows }], bindings: { moves: 'tk_moves' } };
}

// (p) Home base: tiles over read-only tables that open the app that fills them. The diary tile has no app behind it.
function hub(today) {
  const spec = {
    name: 'Home base', icon: '🏠', minVersion: '0.16.0',
    needs: [
      { slot: 'moves', label: 'Moves', access: 'read', columns: [col('day', 'date'), col('minutes', 'number', { whole: true }), col('what', 'text')] },
      { slot: 'diary', label: 'Diary', access: 'read', columns: [col('day', 'date'), col('line', 'text')] },
    ],
    screens: [{ id: 'home', title: 'Home base', header: 'compact', blocks: [
      { type: 'grid', columns: 2, children: [
        { type: 'stack', surface: 'card', gap: 'xs', open: { app: 'moves' }, children: [
          { type: 'text', text: 'Moving', role: 'caption', tone: 'muted' },
          { type: 'number', value: { agg: 'sum', of: 'moves', col: 'minutes', range: { col: 'day', period: 'week' } }, unit: 'min', size: 'lg' },
          { type: 'text', text: 'Open the move log', role: 'caption' },
        ] },
        { type: 'stack', surface: 'card', gap: 'xs', open: { app: 'diary' }, children: [
          { type: 'text', text: 'Diary', role: 'caption', tone: 'muted' },
          { type: 'number', value: { agg: 'count', of: 'diary' }, unit: 'lines', size: 'lg' },
          { type: 'text', text: 'Open the diary', role: 'caption' },
        ] },
      ] },
    ] }],
  };
  const diary = [[1, 'Quiet day'], [3, 'Long walk']].map(([n, l]) => [ago(today, n), l]);
  return { id: 'tk-hub', after: 'tk-moves', spec, tables: [
    { name: 'tk_moves', columns: spec.needs[0].columns, rows: [], existing: true },
    { name: 'tk_diary', columns: spec.needs[1].columns, rows: diary },
  ], bindings: { moves: 'tk_moves', diary: 'tk_diary' } };
}


export const showcases = (today = new Date()) => [myDay(today), journal(today), budget(today), habits(today), jobs(today), timetable(), plans(today), trends(today), garden(today), notes(today), weightGoal(today), routines(), weekPager(today), coffeeSleep(today), moveLog(today), hub(today)];
