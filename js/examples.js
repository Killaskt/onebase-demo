// Worked examples for the builder, picked per request and per toolkit tier (js/agent.js buildContext), so the prompt
// stays within its size budget. 0.18.0 stage 3: each one is an illustration of an app that meets all 12 "every app must"
// requirements (docs/build-instructions.md section 1: no requirement errors, no req3 or req6 warnings), and they are
// deliberately different in look: band and hero headers (one compact, one with no header), tabs or a single screen where
// that fits, and the main action in the header, in an inline quick_add, on a grid or ring tap, or as Start.
//
// Tiers: an example is shown only to the tiers whose validator accepts every piece in it (`tier`, the lowest such tier,
// worked out from js/spec.js). A topic can have a full version (Opus pieces) and a lite one built from components and
// the original blocks; each tier gets the most capable version it may use. Every spec here validates, lints clean and
// passes the requirement checks (tests/unit/prompt.test.mjs, tests/unit/v18-stage3.test.mjs).
import { trainingLog } from './seed.js';
import { TIERS, tierErrors } from './spec.js';

const col = (key, kind, label, extra = {}) => ({ key, kind, label, ...extra });
const thisWeek = (c) => ({ col: c, period: 'week' });
const clone = (o) => JSON.parse(JSON.stringify(o));

// The Training Log with a home that answers first: this week's sets big in the hero and Start (drawn in the hero), then
// either a heatmap of training days (full) or the recent workouts (lite). Its other screens are the seed's.
function sessionExample(full) {
  const spec = clone(trainingLog);
  spec.minVersion = '0.17.0';
  const home = spec.screens.find((s) => s.id === 'home');
  const recent = home.blocks.find((b) => b.type === 'list');
  home.header = 'hero';
  home.hero = { type: 'hero_number', label: 'Sets this week', unit: 'sets', value: { agg: 'count', of: 'sets', range: { col: 'at', period: 'week' } }, trend: { calc: 'trend', agg: 'count', of: 'sets', period: 'week' } };
  home.blocks = full
    ? [{ type: 'button', label: 'Start workout', action: 'start', slot: 'workouts', style: 'primary' },
      { type: 'section', title: 'Training days', children: [{ type: 'heatmap', of: 'workouts', col: 'started_at', weeks: 12 }] },
      recent]
    : [{ type: 'button', label: 'Start workout', action: 'start', slot: 'workouts', style: 'primary' }, { ...recent, limit: 5 }];
  // Kept short for the prompt budget: no legacy colour, one progress chart (none in full: the heatmap shows it), and a past set can be fixed or deleted on the
  // detail screen (the full loop for sets: added with + Set, changed with the steppers, fixed or deleted there later).
  delete spec.color;
  const progress = spec.screens.find((s) => s.id === 'progress');
  progress.blocks = progress.blocks.filter((b) => !(b.type === 'chart' && b.groupBy));
  if (full) { // the heatmap on home already shows the training over time; history is the only other tab
    spec.screens = spec.screens.filter((s) => s.id !== 'progress');
    spec.tabs = spec.tabs.filter((t) => t.screen !== 'progress');
  }
  const detail = spec.screens.find((s) => s.id === 'workout_detail');
  detail.blocks = detail.blocks.filter((b) => b.type !== 'stats');
  detail.blocks.push({ type: 'list', slot: 'sets', scope: 'row', title: 'Fix a set', cols: { title: 'weight', value: 'reps' }, sort: { col: 'at', dir: 'asc' }, limit: 50, edit: true });
  return spec;
}

// The kids' week: the weekly activities as a grid (a weekday-by-hour matrix in full, a week_planner of days by child in
// lite), this week's one-offs under it, and tabs to the calendar and the full lists where entries are fixed.
function kidsWeek(full) {
  const grid = full
    ? { type: 'matrix', slot: 'activities', x: { col: 'dow', by: 'weekday' }, y: { col: 'at', by: 'hour', from: 15, to: 20 }, today: true, add: true, cell: { type: 'stack', gap: 'none', children: [{ type: 'text', text: '$row.what', role: 'caption' }, { type: 'badge', text: '$row.kid' }] } }
    : { type: 'week_planner', slot: 'activities', day: 'dow', slotCol: 'kid', show: 'what' };
  return {
    name: 'Kids week', icon: '🗓️', description: 'The weekly activities at a glance, and the one-offs on a calendar.', minVersion: '0.17.0',
    look: { hue: 40, mood: 'calm', surface: 'sheet', shape: 'soft', density: 'compact' },
    needs: [
      { slot: 'activities', label: 'Weekly activities', access: 'delete', columns: [col('what', 'text', 'Activity'), col('kid', 'choice', 'Who', { options: ['Maya', 'Leo'] }), col('dow', 'weekday', 'Day'), col('at', 'time', 'Time')] },
      { slot: 'events', label: 'One-off events', access: 'delete', columns: [col('day', 'date', 'Day'), col('what', 'text', 'What'), col('at', 'time', 'Time')] },
    ],
    tabs: [{ screen: 'home', label: 'Week', icon: '🗓️' }, { screen: 'events', label: 'Events', icon: '📅' }, { screen: 'all', label: 'Activities', icon: '🎒' }],
    screens: [
      { id: 'home', title: 'Kids week', header: 'band', blocks: [
        grid,
        { type: 'collection', slot: 'events', title: 'One-offs this week', range: { col: 'day', period: 'week' }, sort: { col: 'day', dir: 'asc' }, limit: 5, empty: 'Nothing extra this week. Add one-offs on the Events tab.', template: { type: 'line', title: '$row.what', subtitle: '$row.at', value: { calc: 'days_left', to: '$row.day' } } },
      ] },
      { id: 'events', title: 'Events', blocks: [
        { type: 'month_calendar', slot: 'events', col: 'day', show: 'what' },
        { type: 'filter', slot: 'events', col: 'day', periods: ['month', 'year', 'all'] },
        { type: 'list', slot: 'events', title: 'All events', cols: { title: 'what', subtitle: 'day', value: 'at' }, sort: { col: 'day', dir: 'desc' }, limit: 100, edit: true },
      ] },
      { id: 'all', title: 'Activities', blocks: [
        { type: 'filter', slot: 'activities', col: 'kid' },
        { type: 'list', slot: 'activities', title: 'Every week', cols: { title: 'what', subtitle: 'kid', value: 'at' }, sort: { col: 'dow', dir: 'asc' }, limit: 50, edit: true },
      ] },
    ],
  };
}

// A journal with tags and people. Full: each person is a card with the entries that mention them (backlinks). Lite: a
// list of people that opens each one. Both: search and every entry on home, Write in the header, a page per person to
// write about them and fix their name.
function journal(full) {
  const people = full
    ? { type: 'collection', slot: 'people', sort: { col: 'name', dir: 'asc' }, empty: 'No one yet. Add a person below.', template: { type: 'stack', surface: 'card', gap: 'sm', open: 'person', children: [
      { type: 'text', text: '$row.name', role: 'title' },
      { type: 'backlinks', of: 'entries', ref: 'person', limit: 3, empty: 'Nothing written yet', template: { type: 'text', text: '$row.title', role: 'caption' } },
    ] } }
    : { type: 'list', slot: 'people', title: 'People', cols: { title: 'name' }, sort: { col: 'name', dir: 'asc' }, limit: 100, open: 'person', edit: true };
  return {
    name: 'Journal', icon: '📓', description: 'Entries with tags, and everything written about each person.', minVersion: '0.17.0',
    look: { hue: 30, mood: 'calm', surface: 'flat', shape: 'soft', density: 'roomy' },
    needs: [
      { slot: 'people', label: 'People', access: 'delete', columns: [col('name', 'text', 'Name')] },
      { slot: 'entries', label: 'Entries', access: 'delete', columns: [col('day', 'date', 'Day'), col('title', 'text', 'Title'), col('body', 'longtext', 'Entry'), col('tags', 'tags', 'Tags'), col('person', 'ref', 'About', { to: 'people' })] },
    ],
    tabs: [{ screen: 'home', label: 'Journal', icon: '📓' }, { screen: 'people', label: 'People', icon: '👥' }],
    screens: [
      { id: 'home', title: 'Journal', header: 'band', blocks: [
        { type: 'button', label: 'Write', to: 'write', style: 'primary' },
        { type: 'search', slot: 'entries', cols: ['title', 'body', 'tags'], placeholder: 'Search entries' },
        { type: 'list', slot: 'entries', title: 'Entries', cols: { title: 'title', subtitle: 'day', value: 'tags' }, sort: { col: 'day', dir: 'desc' }, limit: 100, edit: true },
      ] },
      { id: 'write', title: 'New entry', present: 'sheet', blocks: [
        { type: 'form', slot: 'entries', submit: 'Save', then: 'back', fields: [{ col: 'day' }, { col: 'title' }, { col: 'body' }, { col: 'tags', optional: true }] },
      ] },
      { id: 'people', title: 'People', blocks: [
        ...(full ? [] : [{ type: 'search', slot: 'people', cols: ['name'], placeholder: 'Find someone' }]),
        people,
        { type: 'quick_add', slot: 'people', fields: ['name'], submit: 'Add person' },
      ] },
      { id: 'person', title: 'Person', header: 'compact', blocks: [
        { type: 'detail_header', slot: 'people', title: 'name' },
        { type: 'form', slot: 'entries', scope: 'row', submit: 'Write about them', fields: [{ col: 'day' }, { col: 'title' }, { col: 'body' }, { col: 'tags', optional: true }] },
        { type: 'list', slot: 'entries', scope: 'row', title: 'About them', cols: { title: 'title', subtitle: 'day' }, sort: { col: 'day', dir: 'desc' }, limit: 50, edit: true },
        ...(full ? [{ type: 'list', slot: 'people', scope: 'row', title: 'Name', cols: { title: 'name' }, sort: { col: 'name', dir: 'asc' }, limit: 1, edit: true }] : []),
      ] },
    ],
  };
}

// A morning overview of tables other apps fill (read slots): nothing to add here, each card opens the app that fills it.
// Full: no header, a greeting and a pager of three cards. Lite (base pieces): the band and a grid of three tiles.
function morning(full) {
  const run = { type: 'number', label: 'Km this week', unit: 'km', size: 'xl', value: { agg: 'sum', of: 'runs', col: 'km', range: thisWeek('day') }, trend: { calc: 'trend', agg: 'sum', of: 'runs', col: 'km', period: 'week' } };
  const water = { type: 'ring', label: 'Water today', unit: 'glasses', size: 'lg', value: { agg: 'sum', of: 'water', col: 'glasses', range: { col: 'day', period: 'today' } }, goal: 8 };
  const mood = { type: 'number', label: 'Mood this week', unit: '/ 5', size: 'xl', value: { agg: 'avg', of: 'mood', col: 'score', range: thisWeek('day') }, trend: { calc: 'trend', agg: 'avg', of: 'mood', col: 'score', period: 'week' } };
  const card = (app, kids, extra = {}) => ({ type: 'stack', surface: 'card', gap: 'md', open: { app }, ...extra, children: kids });
  const blocks = full
    ? [{ type: 'text', text: 'Good morning', role: 'display' },
      { type: 'pager', pages: [
        { label: 'Running', children: [card('runs', [run, { type: 'sparkline', of: 'runs', x: 'day', y: 'km', agg: 'sum', bucket: 'day' }])] },
        { label: 'Water', children: [card('water', [water, { type: 'heatmap', of: 'water', col: 'day', weeks: 8, value: { agg: 'sum', col: 'glasses' } }], { align: 'center' })] },
        { label: 'Mood', children: [card('mood', [mood, { type: 'sparkline', of: 'mood', x: 'day', y: 'score', agg: 'avg', bucket: 'day' }])] },
      ] }]
    : [{ type: 'grid', columns: 2, children: [
      card('runs', [{ ...run, size: 'lg' }]),
      card('mood', [{ ...mood, size: 'lg' }]),
      card('water', [water], { align: 'center', span: 2 }),
    ] }];
  return {
    name: 'Morning', icon: '🌅', description: full ? 'Runs, water and mood on three swipeable cards.' : 'Runs, water and mood on three tiles.', minVersion: '0.17.0',
    look: { hue: 230, mood: 'calm', surface: 'cards', shape: 'soft', density: 'roomy' },
    needs: [
      { slot: 'runs', label: 'Runs', access: 'read', columns: [col('day', 'date', 'Day'), col('km', 'number', 'Km')] },
      { slot: 'water', label: 'Water', access: 'read', columns: [col('day', 'date', 'Day'), col('glasses', 'number', 'Glasses', { whole: true })] },
      { slot: 'mood', label: 'Mood', access: 'read', columns: [col('day', 'date', 'Day'), col('score', 'number', 'Mood', { whole: true })] },
    ],
    screens: [{ id: 'home', title: 'Morning', header: full ? 'none' : 'band', blocks }],
  };
}

const RAW = [
  {
    id: 'habits', topic: 'habits', match: /habit|streak|tick|every ?day|daily|practi[cs]e|squares|github/gi,
    request: 'tick off piano, spanish and a run each day and keep my streaks going',
    brief: 'Shape: log of daily ticks. Home: this week and this month as two figures, then the habit_grid (one tap ticks a day, a streak per practice). History tab: every tick, to fix or delete one. A new practice is a chat edit (the options).',
    spec: {
      name: 'Practice', icon: '🎹', description: 'Tick off each practice once a day and keep the streaks going.', minVersion: '0.17.0',
      look: { hue: 290, mood: 'calm', surface: 'cards', shape: 'soft', density: 'roomy' },
      needs: [{ slot: 'practice', label: 'Practice ticks', access: 'delete', columns: [col('what', 'choice', 'Practice', { options: ['Piano', 'Spanish', 'Run'] }), col('day', 'date', 'Day')] }],
      tabs: [{ screen: 'home', label: 'Today', icon: '✅' }, { screen: 'history', label: 'History', icon: '🕘' }],
      screens: [
        { id: 'home', title: 'Practice', header: 'band', blocks: [
          { type: 'stat_tiles', items: [
            { label: 'Ticks this week', unit: 'ticks', value: { agg: 'count', of: 'practice', range: thisWeek('day') } },
            { label: 'Ticks this month', unit: 'ticks', value: { agg: 'count', of: 'practice', range: { col: 'day', period: 'month' } } },
          ] },
          { type: 'habit_grid', slot: 'practice', habit: 'what', col: 'day', weeks: 8 },
        ] },
        { id: 'history', title: 'History', blocks: [
          { type: 'filter', slot: 'practice', col: 'what' },
          { type: 'list', slot: 'practice', title: 'Every tick', cols: { title: 'what', subtitle: 'day' }, sort: { col: 'day', dir: 'desc' }, limit: 100, edit: true },
        ] },
      ],
    },
  },
  {
    id: 'board', topic: 'board', match: /stage|pipeline|applica|\bjobs?\b|\blead|client|status|kanban|board|project|freelanc|follow|\bdue\b|remind|water/gi,
    request: 'my freelance jobs from lead to paid, and what is due soon',
    brief: 'Shape: planner of jobs that move through stages. Home: New job in the header, money waiting and jobs on the go as tiles, a kanban by stage, then what is due soon sorted by days left with a Paid action. All jobs tab: the full list to fix or delete. Adding is a sheet.',
    spec: {
      name: 'Gigs', icon: '🧾', description: 'Jobs on a board from lead to paid, with what is due next.', minVersion: '0.17.0',
      look: { hue: 200, mood: 'calm', surface: 'sheet', shape: 'sharp', density: 'compact' },
      needs: [{ slot: 'jobs', label: 'Jobs', access: 'delete', columns: [col('client', 'text', 'Client'), col('job', 'text', 'Job'), col('stage', 'choice', 'Stage', { options: ['Lead', 'Quoted', 'Working', 'Invoiced', 'Paid'] }), col('due', 'date', 'Due'), col('fee', 'number', 'Fee', { format: 'currency' })] }],
      tabs: [{ screen: 'home', label: 'Board', icon: '🗂️' }, { screen: 'all', label: 'All jobs', icon: '📋' }],
      screens: [
        { id: 'home', title: 'Gigs', header: 'band', blocks: [
          { type: 'button', label: 'New job', to: 'add', style: 'primary' },
          { type: 'stat_tiles', items: [
            { label: 'Waiting to be paid', format: 'currency', value: { agg: 'sum', of: 'jobs', col: 'fee', where: [{ col: 'stage', op: 'eq', value: 'Invoiced' }] } },
            { label: 'On the go', unit: 'jobs', value: { agg: 'count', of: 'jobs', where: [{ col: 'stage', op: 'eq', value: 'Working' }] } },
          ] },
          { type: 'kanban', slot: 'jobs', col: 'stage', title: 'client', subtitle: 'job', empty: 'No jobs yet. Tap New job to add one.' },
          { type: 'collection', slot: 'jobs', title: 'Due soon', limit: 5, where: [{ col: 'stage', op: 'ne', value: 'Paid' }], sort: { by: { calc: 'days_left', to: '$row.due' }, dir: 'asc' }, empty: 'Nothing due. Jobs with a due date show here.', template: { type: 'line', title: '$row.client', subtitle: '$row.job', value: { calc: 'days_left', to: '$row.due' }, children: [
            { type: 'action', label: 'Paid', op: 'update', target: 'row', set: { stage: 'Paid' }, style: 'secondary' },
          ] } },
        ] },
        { id: 'add', title: 'New job', present: 'sheet', blocks: [
          { type: 'form', slot: 'jobs', submit: 'Add job', then: 'back', fields: [{ col: 'client', suggest: true }, { col: 'job' }, { col: 'stage' }, { col: 'due' }, { col: 'fee' }] },
        ] },
        { id: 'all', title: 'All jobs', blocks: [
          { type: 'filter', slot: 'jobs', col: 'stage' },
          { type: 'list', slot: 'jobs', title: 'Jobs', cols: { title: 'client', subtitle: 'job', value: 'fee' }, sort: { col: 'due', dir: 'desc' }, limit: 100, edit: true },
        ] },
      ],
    },
  },
  {
    id: 'budget', topic: 'budget', match: /budget|\bleft\b|spen[dt]|money|envelope|limit|bills?|saving|afford|categor/gi,
    request: 'envelope budget: a limit per envelope each month and what I have left',
    brief: 'Shape: dashboard of money against limits. Home: what is left this month as the hero, a ring per envelope (ring_set); tapping one opens it to add a spend in two fields. New envelope is a sheet. Tabs: Spends (every spend, to fix or delete) and Limits (each envelope\'s limit).',
    spec: {
      name: 'Envelopes', icon: '✉️', description: 'What is left this month, envelope by envelope.', minVersion: '0.17.0',
      look: { hue: 170, mood: 'dark', surface: 'cards', shape: 'soft', density: 'roomy' },
      needs: [
        { slot: 'envelopes', label: 'Envelopes', access: 'delete', columns: [col('name', 'text', 'Envelope'), col('limit', 'number', 'Monthly limit', { format: 'currency' })] },
        { slot: 'spends', label: 'Spends', access: 'delete', columns: [col('envelope', 'ref', 'Envelope', { to: 'envelopes' }), col('amount', 'number', 'Amount', { format: 'currency' }), col('day', 'date', 'Day'), col('note', 'text', 'Note')] },
      ],
      tabs: [{ screen: 'home', label: 'Left', icon: '✉️' }, { screen: 'spends', label: 'Spends', icon: '🧾' }, { screen: 'limits', label: 'Limits', icon: '🎯' }],
      screens: [
        { id: 'home', title: 'Envelopes', header: 'hero',
          hero: { type: 'hero_number', label: 'Left this month', format: 'currency', value: { calc: 'left', limit: { agg: 'sum', of: 'envelopes', col: 'limit' }, used: { agg: 'sum', of: 'spends', col: 'amount', range: { col: 'day', period: 'month' } } } },
          blocks: [
            { type: 'note', text: 'Tap an envelope to add a spend.' },
            { type: 'ring_set', slot: 'envelopes', name: 'name', limit: 'limit', of: 'spends', col: 'amount', date: 'day', rowOpen: 'envelope' },
            { type: 'button', label: 'New envelope', to: 'new', style: 'secondary' },
          ] },
        { id: 'envelope', title: 'Envelope', blocks: [
          { type: 'detail_header', slot: 'envelopes', title: 'name', badges: ['limit'] },
          { type: 'quick_add', slot: 'spends', scope: 'row', fields: ['amount', 'day', { col: 'note', optional: true }], submit: 'Add spend' },
          { type: 'list', slot: 'spends', scope: 'row', title: 'Spent', cols: { title: 'note', subtitle: 'day', value: 'amount' }, sort: { col: 'day', dir: 'desc' }, limit: 30, edit: true },
        ] },
        { id: 'new', title: 'New envelope', present: 'sheet', blocks: [
          { type: 'form', slot: 'envelopes', submit: 'Add envelope', then: 'back', fields: [{ col: 'name' }, { col: 'limit' }] },
        ] },
        { id: 'spends', title: 'Spends', blocks: [
          { type: 'filter', slot: 'spends', col: 'day', periods: ['month', 'last90', 'all'] },
          { type: 'list', slot: 'spends', title: 'Every spend', rule: true, cols: { title: 'note', subtitle: 'day', value: 'amount' }, sort: { col: 'day', dir: 'desc' }, limit: 100, edit: true },
        ] },
        { id: 'limits', title: 'Limits', blocks: [
          { type: 'list', slot: 'envelopes', title: 'Monthly limits', cols: { title: 'name', value: 'limit' }, sort: { col: 'name', dir: 'asc' }, limit: 12, edit: true },
        ] },
      ],
    },
  },
  {
    id: 'weight', topic: 'weight', match: /weigh|\bkg\b|\blbs?\b|goal|target|lose|\bgain|body|\bby (spring|summer|autumn|fall|winter|june|july|christmas)|progress/gi,
    request: 'log my weigh-ins and show if I will get down to 85 kg by the end of June',
    brief: 'Shape: log toward a goal. Home: the goal_chart answers "on track?" (now, where the trend lands by 30 June, the goal line), a one-field quick_add for today\'s weight right under it, then the lowest so far and weigh-ins this month. History tab: every weigh-in, to fix or delete.',
    spec: {
      name: 'Weight', icon: '⚖️', description: 'Weigh-ins and whether the trend reaches the goal in time.', minVersion: '0.17.0',
      look: { hue: 150, mood: 'calm', surface: 'cards', shape: 'soft', density: 'roomy' },
      needs: [{ slot: 'weighins', label: 'Weigh-ins', access: 'delete', columns: [col('weighed_on', 'date', 'Day'), col('kg', 'number', 'Weight')] }],
      tabs: [{ screen: 'home', label: 'Weight', icon: '⚖️' }, { screen: 'history', label: 'History', icon: '📋' }],
      screens: [
        { id: 'home', title: 'Weight', header: 'band', blocks: [
          { type: 'goal_chart', slot: 'weighins', x: 'weighed_on', y: 'kg', goal: 85, by: '2027-06-30', unit: 'kg', title: 'Toward 85 kg' },
          { type: 'quick_add', slot: 'weighins', fields: ['kg'], submit: 'Log weigh-in' },
          { type: 'stat_tiles', items: [
            { label: 'Lowest so far', unit: 'kg', value: { agg: 'min', of: 'weighins', col: 'kg' } },
            { label: 'Weigh-ins this month', unit: 'times', value: { agg: 'count', of: 'weighins', range: { col: 'weighed_on', period: 'month' } } },
          ] },
        ] },
        { id: 'history', title: 'History', blocks: [
          { type: 'filter', slot: 'weighins', col: 'weighed_on', periods: ['last90', 'year', 'all'] },
          { type: 'list', slot: 'weighins', title: 'Every weigh-in', rule: true, cols: { title: 'weighed_on', value: 'kg' }, sort: { col: 'weighed_on', dir: 'desc' }, limit: 100, edit: true },
        ] },
      ],
    },
  },
  {
    id: 'calculator', topic: 'calculator', match: /calculat|\bsplit|\btips?\b|\bloan|mortgage|interest|convert|percent|how much|what ?if|estimat|break[- ]?even/gi,
    request: 'split the dinner bill with a tip between friends',
    brief: 'Shape: calculator. One screen fits: the answer (each person\'s share) works out as they type, with the numbers from the request as defaults. Nothing is stored, so no history or tabs.',
    spec: {
      name: 'Split', icon: '🧮', description: 'Each person\'s share of the bill, tip included.', minVersion: '0.17.0',
      look: { hue: 50, mood: 'calm', surface: 'sheet', shape: 'sharp', density: 'roomy' },
      needs: [],
      screens: [{ id: 'home', title: 'Split the bill', header: 'compact', blocks: [
        { type: 'calculator', inputs: [
          { key: 'bill', label: 'Bill', kind: 'currency', default: 120 },
          { key: 'tip', label: 'Tip', kind: 'percent', default: 12, control: 'slider', min: 0, max: 25 },
          { key: 'people', label: 'People', kind: 'whole', default: 4, control: 'stepper', min: 1, max: 20 },
        ], outputs: [
          { key: 'total', label: 'Total with tip', expr: 'bill * (1 + tip / 100)', format: 'currency' },
          { label: 'Each pays', expr: 'total / people', format: 'currency', big: true },
        ] },
        { type: 'note', text: 'Change any number and the shares update.' },
      ] }],
    },
  },
  {
    id: 'week', topic: 'week', match: /timetable|schedule|class|lesson|weekly|\brota|shift|calendar|appointment|event|meal|\bplan|\bkids?\b|activit/gi,
    request: "my kids' weekly activities after school, and one-off events",
    brief: 'Shape: planner. Home: a weekday-by-hour matrix of the weekly activities (entered once, today highlighted, tap a cell to add), then this week\'s one-offs with days left. Tabs: Events (a month calendar and the list) and Activities (the list, to fix or delete).',
    spec: kidsWeek(true),
  },
  {
    id: 'week-lite', topic: 'week', match: /timetable|schedule|class|lesson|weekly|\brota|shift|calendar|appointment|event|meal|\bplan|\bkids?\b|activit/gi,
    request: "my kids' weekly activities after school, and one-off events",
    brief: 'Shape: planner. Home: a week_planner of days by child (entered once, tap a cell to add), then this week\'s one-offs with days left. Tabs: Events (a month calendar and the list) and Activities (the list, to fix or delete).',
    spec: kidsWeek(false),
  },
  {
    id: 'journal', topic: 'journal', match: /journal|diary|\bnotes?\b|\btags?\b|people|friends|wrote|ideas?|reflect|mention|obsidian|books?|recipes?|collection/gi,
    request: 'a journal where I tag entries and see everything I wrote about each person',
    brief: 'Shape: collection of writing. Home: Write in the header, search and every entry (tap to fix). People: a card per person with the entries that mention them (backlinks); a person\'s page writes about them.',
    spec: journal(true),
  },
  {
    id: 'journal-lite', topic: 'journal', match: /journal|diary|\bnotes?\b|\btags?\b|people|friends|wrote|ideas?|reflect|mention|obsidian|books?|recipes?|collection/gi,
    request: 'a journal where I tag entries and see everything I wrote about each person',
    brief: 'Shape: collection of writing. Home: Write in the header, search and every entry (tap to fix). People: a list (tap to open, pencil to rename); a person\'s page lists what was written about them and writes a new one.',
    spec: journal(false),
  },
  {
    id: 'dashboard', topic: 'dashboard', match: /dashboard|overview|my day|one screen|glance|summary|across|all my|morning|today'?s/gi,
    request: 'a morning overview of my runs, water and mood (I log them in other apps)',
    brief: 'Shape: dashboard over tables the person already has (read slots bound to them). Home: a greeting and a pager of three cards (a figure with a trend, a sparkline or heatmap, a ring); each card opens the app that fills it. Nothing is added here, so no forms and one screen.',
    spec: morning(true),
  },
  {
    id: 'dashboard-lite', topic: 'dashboard', match: /dashboard|overview|my day|one screen|glance|summary|across|all my|morning|today'?s/gi,
    request: 'a morning overview of my runs, water and mood (I log them in other apps)',
    brief: 'Shape: dashboard over tables the person already has (read slots bound to them). Home: a grid of three tiles (km this week, mood this week, a ring of water today); each opens the app that fills it. Nothing is added here, so one screen.',
    spec: morning(false),
  },
  {
    id: 'session', topic: 'session', match: /workout|\bgym\b|\blift|session|\bsets?\b|\breps?\b|training|exercise|routine/gi,
    request: 'workout tracker',
    brief: 'Shape: session + log (they train in live workouts and want progress). Records: workouts (flow), exercises (child flow) with sets as cards on the active screen. Home: sets this week as the hero with Start, a heatmap of training days, the last 3 workouts. Tabs: home, history.',
    spec: sessionExample(true),
  },
  {
    id: 'session-lite', topic: 'session', match: /workout|\bgym\b|\blift|session|\bsets?\b|\breps?\b|training|exercise|routine/gi,
    request: 'workout tracker',
    brief: 'Shape: session + log (they train in live workouts and want progress). Records: workouts (flow), exercises (child flow) with sets as cards on the active screen. Home: sets this week as the hero with Start, the last 5 workouts. Tabs: home, history, progress.',
    spec: sessionExample(false),
  },
];

// The lowest tier whose validator accepts every piece of a spec (null: none, never the case for an example).
const lowestTier = (spec) => TIERS.find((t) => !tierErrors(spec, t).length) || null;
export const EXAMPLES = RAW.map((e) => ({ ...e, tier: lowestTier(e.spec) }));
// Can `tier` (null: no tier, everything) be shown example e?
export const fitsTier = (e, tier) => !tier || !TIERS.includes(tier) || TIERS.indexOf(e.tier) <= TIERS.indexOf(tier);

// The examples a tier sees: per topic the most capable version it may use (the full one first in RAW, then lite).
export function examplesFor(tier = null) {
  const seen = new Set();
  return EXAMPLES.filter((e) => {
    if (!fitsTier(e, tier) || seen.has(e.topic)) return false;
    seen.add(e.topic);
    return true;
  });
}

// The examples for a request, best match first; when fewer than `n` match, the rest are the defaults below (different
// looks: a band header with tabs, a hero, a log with an inline add), so the model always sees structures unlike each other.
const DEFAULTS = ['board', 'budget', 'weight', 'week', 'habits', 'journal', 'dashboard'];
export function pickExamples(text, n = 2, tier = null) {
  const t = String(text || '');
  const pool = examplesFor(tier);
  const hits = pool.map((e, i) => ({ e, i, k: (t.match(e.match) || []).length })).filter((h) => h.k > 0).sort((a, b) => b.k - a.k || a.i - b.i).map((h) => h.e);
  const out = hits.slice(0, n);
  for (const topic of DEFAULTS) {
    if (out.length >= n) break;
    const e = pool.find((x) => x.topic === topic);
    if (e && !out.includes(e)) out.push(e);
  }
  return out;
}

export function formatExample(e) {
  return `Example, an illustration (one way to meet the requirements, not a template): "${e.request}"\n<brief>${e.brief}</brief>\n\`\`\`json\n${JSON.stringify(e.spec)}\n\`\`\``;
}
