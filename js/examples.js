// Toolkit v2 PR D (0.17.0): worked examples for the builder, picked per request (js/agent.js buildContext) so the
// prompt stays within its size budget. They are deliberately different from each other, so the model sees a range of
// structures instead of one pattern to copy: a habit matrix, a board, a hero number with rings, a week timetable with a
// calendar, a journal with tags and backlinks, and a pager dashboard over tables other apps fill. The Training Log
// (js/seed.js) is the session example. Every spec here validates and lints clean (tests/unit/prompt.test.mjs).
import { trainingLog } from './seed.js';

const col = (key, kind, label, extra = {}) => ({ key, kind, label, ...extra });
const thisWeek = (c) => ({ col: c, period: 'week' });

// The Training Log with a home that answers first: this week's sets big in the band, Start, and a heatmap of the
// training days, instead of the stats, button and list every app used to get. Its other screens are unchanged.
function sessionExample() {
  const spec = JSON.parse(JSON.stringify(trainingLog));
  spec.minVersion = '0.17.0';
  const home = spec.screens.find((s) => s.id === 'home');
  const recent = home.blocks.find((b) => b.type === 'list');
  home.header = 'hero';
  home.hero = { type: 'hero_number', label: 'Sets this week', value: { agg: 'count', of: 'sets', range: { col: 'at', period: 'week' } }, trend: { calc: 'trend', agg: 'count', of: 'sets', period: 'week' } };
  home.blocks = [
    { type: 'button', label: 'Start workout', action: 'start', slot: 'workouts', style: 'primary' },
    { type: 'section', title: 'Training days', children: [{ type: 'heatmap', of: 'workouts', col: 'started_at', weeks: 12 }] },
    recent,
  ];
  return spec;
}

export const EXAMPLES = [
  {
    id: 'habits', match: /habit|streak|tick|every ?day|daily|practi[cs]e|squares|github/gi,
    request: 'tick off piano, spanish and a run each day and keep my streaks going',
    brief: 'Shape: log of daily ticks. Home: habit_grid (a week of one-tap ticks, then a streak and heatmap per practice); no list, no tabs: ticking is the whole job.',
    spec: {
      name: 'Practice', icon: '🎹', description: 'Tick off each practice once a day and keep the streaks going.', minVersion: '0.17.0',
      look: { hue: 290, mood: 'calm', surface: 'cards', shape: 'soft', density: 'roomy' },
      needs: [{ slot: 'practice', label: 'Practice ticks', access: 'write', columns: [col('what', 'choice', 'Practice', { options: ['Piano', 'Spanish', 'Run'] }), col('day', 'date', 'Day')] }],
      screens: [{ id: 'home', title: 'Practice', header: 'compact', blocks: [
        { type: 'habit_grid', slot: 'practice', habit: 'what', col: 'day', weeks: 12 },
      ] }],
    },
  },
  {
    id: 'board', match: /stage|pipeline|applica|\bjobs?\b|\blead|client|status|kanban|board|project|freelanc|follow|\bdue\b|remind|water/gi,
    request: 'my freelance jobs from lead to paid, and what is due soon',
    brief: 'Shape: planner of jobs that move through stages. Home: money waiting as stat_tiles, a kanban by stage, a due-soon list sorted by days left with a Paid action; adding is a sheet.',
    spec: {
      name: 'Gigs', icon: '🧾', description: 'Jobs on a board from lead to paid, with what is due next.', minVersion: '0.17.0',
      look: { hue: 200, mood: 'calm', surface: 'sheet', shape: 'sharp', density: 'compact' },
      needs: [{ slot: 'jobs', label: 'Jobs', access: 'write', columns: [col('client', 'text', 'Client'), col('job', 'text', 'Job'), col('stage', 'choice', 'Stage', { options: ['Lead', 'Quoted', 'Working', 'Invoiced', 'Paid'] }), col('due', 'date', 'Due'), col('fee', 'number', 'Fee', { format: 'currency' })] }],
      screens: [
        { id: 'home', title: 'Gigs', header: 'compact', blocks: [
          { type: 'stat_tiles', items: [
            { label: 'Waiting to be paid', format: 'currency', value: { agg: 'sum', of: 'jobs', col: 'fee', where: [{ col: 'stage', op: 'eq', value: 'Invoiced' }] } },
            { label: 'On the go', value: { agg: 'count', of: 'jobs', where: [{ col: 'stage', op: 'eq', value: 'Working' }] } },
          ] },
          { type: 'kanban', slot: 'jobs', col: 'stage', title: 'client', subtitle: 'job' },
          { type: 'section', title: 'Due soon', action: { type: 'button', label: 'New job', to: 'add', style: 'primary' }, children: [
            { type: 'collection', slot: 'jobs', limit: 5, where: [{ col: 'stage', op: 'ne', value: 'Paid' }], sort: { by: { calc: 'days_left', to: '$row.due' }, dir: 'asc' }, empty: 'Nothing due', template: { type: 'row', children: [
              { type: 'text', text: '$row.client', role: 'body' },
              { type: 'number', width: 'fit', unit: 'days', value: { calc: 'days_left', to: '$row.due' } },
              { type: 'action', width: 'fit', label: 'Paid', op: 'update', target: 'row', set: { stage: 'Paid' }, style: 'secondary' },
            ] } },
          ] },
        ] },
        { id: 'add', title: 'New job', present: 'sheet', blocks: [
          { type: 'form', slot: 'jobs', submit: 'Add job', then: 'back', fields: [{ col: 'client', suggest: true }, { col: 'job' }, { col: 'stage' }, { col: 'due' }, { col: 'fee' }] },
        ] },
      ],
    },
  },
  {
    id: 'budget', match: /budget|\bleft\b|spen[dt]|money|envelope|limit|bills?|saving|afford|categor/gi,
    request: 'envelope budget: a limit per envelope each month and what I have left',
    brief: 'Shape: dashboard of money against limits. Home: hero number of what is left this month, a ring per envelope (ring_set); tapping one opens it to add a spend in two fields. No history tab: the envelope screen lists its spends.',
    spec: {
      name: 'Envelopes', icon: '✉️', description: 'What is left this month, envelope by envelope.', minVersion: '0.17.0',
      look: { hue: 170, mood: 'dark', surface: 'cards', shape: 'soft', density: 'roomy' },
      needs: [
        { slot: 'envelopes', label: 'Envelopes', access: 'write', columns: [col('name', 'text', 'Envelope'), col('limit', 'number', 'Monthly limit', { format: 'currency' })] },
        { slot: 'spends', label: 'Spends', access: 'write', columns: [col('envelope', 'ref', 'Envelope', { to: 'envelopes' }), col('amount', 'number', 'Amount', { format: 'currency' }), col('day', 'date', 'Day'), col('note', 'text', 'Note')] },
      ],
      screens: [
        { id: 'home', title: 'Envelopes', header: 'hero',
          hero: { type: 'hero_number', label: 'Left this month', format: 'currency', value: { calc: 'left', limit: { agg: 'sum', of: 'envelopes', col: 'limit' }, used: { agg: 'sum', of: 'spends', col: 'amount', range: { col: 'day', period: 'month' } } } },
          blocks: [
            { type: 'ring_set', slot: 'envelopes', name: 'name', limit: 'limit', of: 'spends', col: 'amount', date: 'day', rowOpen: 'envelope' },
            { type: 'section', title: 'New envelope', collapsible: true, children: [{ type: 'quick_add', slot: 'envelopes', fields: ['name', 'limit'], submit: 'Add envelope' }] },
          ] },
        { id: 'envelope', title: 'Envelope', blocks: [
          { type: 'detail_header', slot: 'envelopes', title: 'name', badges: ['limit'] },
          { type: 'quick_add', slot: 'spends', scope: 'row', fields: ['amount', 'day', { col: 'note', optional: true }], submit: 'Spend' },
          { type: 'list', slot: 'spends', scope: 'row', title: 'Spent', cols: { title: 'note', subtitle: 'day', value: 'amount' }, sort: { col: 'day', dir: 'desc' }, limit: 30, edit: true },
        ] },
      ],
    },
  },
  {
    id: 'week', match: /timetable|schedule|class|lesson|weekly|\brota|shift|calendar|appointment|event|meal|\bplan|\bkids?\b|activit/gi,
    request: "my kids' weekly activities after school, and one-off events",
    brief: 'Shape: planner. Home: a week matrix (weekday by hour, repeating activities entered once, today highlighted) and a month calendar of one-off events under it.',
    spec: {
      name: 'Kids week', icon: '🗓️', description: 'The weekly activities at a glance, and the one-offs on a calendar.', minVersion: '0.17.0',
      look: { hue: 40, mood: 'calm', surface: 'sheet', shape: 'soft', density: 'compact' },
      needs: [
        { slot: 'activities', label: 'Weekly activities', access: 'write', columns: [col('what', 'text', 'Activity'), col('kid', 'choice', 'Who', { options: ['Maya', 'Leo'] }), col('dow', 'weekday', 'Day'), col('at', 'time', 'Time')] },
        { slot: 'events', label: 'Events', access: 'write', columns: [col('day', 'date', 'Day'), col('what', 'text', 'What'), col('at', 'time', 'Time')] },
      ],
      screens: [{ id: 'home', title: 'Kids week', header: 'compact', blocks: [
        { type: 'matrix', slot: 'activities', x: { col: 'dow', by: 'weekday' }, y: { col: 'at', by: 'hour', from: 15, to: 20 }, today: true, add: true, cell: { type: 'stack', gap: 'none', children: [{ type: 'text', text: '$row.what', role: 'caption' }, { type: 'badge', text: '$row.kid' }] } },
        { type: 'section', title: 'One-offs', children: [{ type: 'month_calendar', slot: 'events', col: 'day', show: 'what' }] },
      ] }],
    },
  },
  {
    id: 'journal', match: /journal|diary|\bnotes?\b|\btags?\b|people|friends|wrote|ideas?|reflect|mention|obsidian|books?|recipes?|collection/gi,
    request: 'a journal where I tag entries and see everything I wrote about each person',
    brief: 'Shape: collection of writing. Home: search and a timeline of entries (tags show as chips); People: a card per person with the entries that mention them (backlinks); writing about someone starts from their page.',
    spec: {
      name: 'Journal', icon: '📓', description: 'Entries with tags, and everything written about each person.', minVersion: '0.17.0',
      look: { hue: 30, mood: 'calm', surface: 'flat', shape: 'soft', density: 'roomy' },
      needs: [
        { slot: 'people', label: 'People', access: 'write', columns: [col('name', 'text', 'Name')] },
        { slot: 'entries', label: 'Entries', access: 'write', columns: [col('day', 'date', 'Day'), col('title', 'text', 'Title'), col('body', 'longtext', 'Entry'), col('tags', 'tags', 'Tags'), col('person', 'ref', 'About', { to: 'people' })] },
      ],
      tabs: [{ screen: 'home', label: 'Journal', icon: '📓' }, { screen: 'people', label: 'People', icon: '👥' }],
      screens: [
        { id: 'home', title: 'Journal', header: 'compact', blocks: [
          { type: 'search', slot: 'entries', cols: ['title', 'body', 'tags'], placeholder: 'Search entries' },
          { type: 'timeline', slot: 'entries', col: 'day', title: 'title', subtitle: 'tags' },
          { type: 'button', label: 'Write', to: 'write', style: 'primary' },
        ] },
        { id: 'write', title: 'New entry', present: 'sheet', blocks: [
          { type: 'form', slot: 'entries', submit: 'Save', then: 'back', fields: [{ col: 'day' }, { col: 'title' }, { col: 'body' }, { col: 'tags', optional: true }] },
        ] },
        { id: 'people', title: 'People', header: 'compact', blocks: [
          { type: 'collection', slot: 'people', sort: { col: 'name', dir: 'asc' }, empty: 'No one yet', template: { type: 'stack', surface: 'card', gap: 'sm', open: 'person', children: [
            { type: 'text', text: '$row.name', role: 'title' },
            { type: 'backlinks', of: 'entries', ref: 'person', limit: 3, empty: 'Nothing written yet', template: { type: 'text', text: '$row.title', role: 'caption' } },
          ] } },
          { type: 'quick_add', slot: 'people', fields: ['name'], submit: 'Add person' },
        ] },
        { id: 'person', title: 'Person', blocks: [
          { type: 'detail_header', slot: 'people', title: 'name' },
          { type: 'form', slot: 'entries', scope: 'row', submit: 'Write about them', fields: [{ col: 'day' }, { col: 'title' }, { col: 'body' }, { col: 'tags', optional: true }] },
          { type: 'list', slot: 'entries', scope: 'row', title: 'Entries', cols: { title: 'title', subtitle: 'day' }, sort: { col: 'day', dir: 'desc' }, limit: 50, edit: true },
        ] },
      ],
    },
  },
  {
    id: 'dashboard', match: /dashboard|overview|my day|one screen|glance|summary|across|all my|morning|today'?s/gi,
    request: 'a morning overview of my runs, water and mood (I log them in other apps)',
    brief: 'Shape: dashboard over tables the person already has (read slots bound to them). Home: no header, a greeting, a pager of three cards (a figure with a trend, a sparkline or heatmap, a ring); each card opens the app that fills it. No forms, no tabs.',
    spec: {
      name: 'Morning', icon: '🌅', description: 'Runs, water and mood on three swipeable cards.', minVersion: '0.17.0',
      look: { hue: 230, mood: 'calm', surface: 'cards', shape: 'soft', density: 'roomy' },
      needs: [
        { slot: 'runs', label: 'Runs', access: 'read', columns: [col('day', 'date', 'Day'), col('km', 'number', 'Km')] },
        { slot: 'water', label: 'Water', access: 'read', columns: [col('day', 'date', 'Day'), col('glasses', 'number', 'Glasses', { whole: true })] },
        { slot: 'mood', label: 'Mood', access: 'read', columns: [col('day', 'date', 'Day'), col('score', 'number', 'Mood', { whole: true })] },
      ],
      screens: [{ id: 'home', title: 'Morning', header: 'none', blocks: [
        { type: 'text', text: 'Good morning', role: 'display' },
        { type: 'pager', pages: [
          { label: 'Running', children: [{ type: 'stack', surface: 'card', gap: 'md', open: { app: 'runs' }, children: [
            { type: 'number', label: 'Km this week', unit: 'km', size: 'xl', value: { agg: 'sum', of: 'runs', col: 'km', range: thisWeek('day') }, trend: { calc: 'trend', agg: 'sum', of: 'runs', col: 'km', period: 'week' } },
            { type: 'sparkline', of: 'runs', x: 'day', y: 'km', agg: 'sum', bucket: 'day' },
          ] }] },
          { label: 'Water', children: [{ type: 'stack', surface: 'card', gap: 'md', align: 'center', open: { app: 'water' }, children: [
            { type: 'ring', label: 'Today', size: 'lg', value: { agg: 'sum', of: 'water', col: 'glasses', range: { col: 'day', period: 'today' } }, goal: 8 },
            { type: 'heatmap', of: 'water', col: 'day', weeks: 8, value: { agg: 'sum', col: 'glasses' } },
          ] }] },
          { label: 'Mood', children: [{ type: 'stack', surface: 'card', gap: 'md', open: { app: 'mood' }, children: [
            { type: 'number', label: 'Mood this week', size: 'xl', value: { agg: 'avg', of: 'mood', col: 'score', range: thisWeek('day') }, trend: { calc: 'trend', agg: 'avg', of: 'mood', col: 'score', period: 'week' } },
            { type: 'sparkline', of: 'mood', x: 'day', y: 'score', agg: 'avg', bucket: 'day' },
          ] }] },
        ] },
      ] }],
    },
  },
  {
    id: 'session', match: /workout|\bgym\b|\blift|session|\bsets?\b|\breps?\b|training|exercise|routine/gi,
    request: 'workout tracker',
    brief: 'Shape: session + log (they train in live workouts and want progress). Records: workouts (flow), exercises (child flow) with sets as cards on the active screen. Home: sets this week as the hero, Start, a heatmap of training days, the last 3 workouts. Tabs: home, history, progress.',
    spec: sessionExample(),
  },
];

// The examples for a request, best match first; when fewer than `n` match, the rest are the defaults below, so the
// model always sees structures unlike each other.
const DEFAULTS = ['dashboard', 'board', 'week', 'budget', 'journal', 'habits'];
export function pickExamples(text, n = 2) {
  const t = String(text || '');
  const hits = EXAMPLES.map((e, i) => ({ e, i, k: (t.match(e.match) || []).length })).filter((h) => h.k > 0).sort((a, b) => b.k - a.k || a.i - b.i).map((h) => h.e);
  const out = hits.slice(0, n);
  for (const id of DEFAULTS) {
    if (out.length >= n) break;
    if (!out.some((e) => e.id === id)) out.push(EXAMPLES.find((e) => e.id === id));
  }
  return out;
}

export function formatExample(e) {
  return `Example: "${e.request}"\n<brief>${e.brief}</brief>\n\`\`\`json\n${JSON.stringify(e.spec)}\n\`\`\``;
}
