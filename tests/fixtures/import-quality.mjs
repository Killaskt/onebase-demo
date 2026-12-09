// What the AI import quality test (tests/eval/import-quality.mjs, L8) asks and what a right answer looks like.
// Mapping cases: the three CSVs the import tests already use, each against the same three tables, so the model also has
// to pick the right table. Photo cases: three synthetic images made by tests/eval/make-photo-fixtures.mjs (a receipt,
// a handwritten-style workout log, a printed bank table), each for one table, with the rows a careful reader would write.
// Nothing here is a secret or a real person's data.

export const TARGETS = [
  { interfaceId: 'igym', name: 'Gym', about: '', table: 'lifts', rows: 0, columns: [{ name: 'day', kind: 'date' }, { name: 'exercise', kind: 'text' }, { name: 'weight', kind: 'number' }, { name: 'reps', kind: 'number' }, { name: 'note', kind: 'text' }] },
  { interfaceId: 'iexp', name: 'Expenses', about: '', table: 'expenses', rows: 0, columns: [{ name: 'date', kind: 'date' }, { name: 'description', kind: 'text' }, { name: 'amount', kind: 'number' }, { name: 'category', kind: 'text' }] },
  { interfaceId: 'ibooks', name: 'Reading', about: '', table: 'books', rows: 0, columns: [{ name: 'title', kind: 'text' }, { name: 'author', kind: 'text' }, { name: 'rating', kind: 'number' }, { name: 'finished', kind: 'date' }, { name: 'pages', kind: 'number' }, { name: 'read', kind: 'boolean' }] },
];
const T = (table) => TARGETS.find((t) => t.table === table);

const col = (to, as, dateFormat) => ({ to, as, ...(dateFormat ? { dateFormat } : {}) });

export const MAP_CASES = [
  {
    id: 'strong-workouts', file: 'strong-workouts.csv', name: 'strong-workouts.csv',
    expected: { target: { interfaceId: 'igym', table: 'lifts' }, columns: {
      Date: col('day', 'date', 'YMD'), 'Workout Name': null, 'Exercise Name': col('exercise', 'text'), 'Set Order': null,
      Weight: col('weight', 'number'), Reps: col('reps', 'number'), Notes: col('note', 'text'),
    } },
  },
  {
    id: 'bank-dmy', file: 'bank-dmy.csv', name: 'bank-dmy.csv',
    expected: { target: { interfaceId: 'iexp', table: 'expenses' }, columns: { Date: col('date', 'date', 'DMY'), Description: col('description', 'text'), Amount: col('amount', 'number') } },
  },
  {
    id: 'goodreads', file: 'goodreads.csv', name: 'goodreads.csv',
    expected: { target: { interfaceId: 'ibooks', table: 'books' }, columns: {
      Title: col('title', 'text'), Author: col('author', 'text'), 'My Rating': col('rating', 'number'), 'Date Read': col('finished', 'date', 'YMD'),
      'Exclusive Shelf': null, 'Number of Pages': col('pages', 'number'), Read: col('read', 'bool'),
    } },
  },
];

// `columns` are the columns the answer is scored on (a column the photo has nothing for is left out); `rows` follow them.
export const PHOTO_CASES = [
  {
    id: 'receipt', file: 'photos/receipt.png', target: T('expenses'),
    note: 'A cafe receipt: the date is printed once at the top and applies to every line. The total line is not an item.',
    expected: { columns: ['date', 'description', 'amount'], rows: [
      ['2024-03-13', 'Flat White', 4.5], ['2024-03-13', 'Almond Croissant', 3.75], ['2024-03-13', 'Sparkling Water', 2.2],
    ] },
  },
  {
    id: 'workout-log', file: 'photos/workout-log.png', target: T('lifts'),
    note: 'A handwritten-style log with the year in the heading.',
    expected: { columns: ['day', 'exercise', 'weight', 'reps'], rows: [
      ['2024-03-04', 'Bench Press', 60, 8], ['2024-03-04', 'Squat', 80, 5], ['2024-03-06', 'Deadlift', 100, 3], ['2024-03-08', 'Overhead Press', 40, 10],
    ] },
  },
  {
    id: 'bank-table', file: 'photos/bank-table.png', target: T('expenses'),
    note: 'A printed statement: dates like "13 Mar 2024", money in and out (out is negative).',
    expected: { columns: ['date', 'description', 'amount'], rows: [
      ['2024-03-13', 'Corner Cafe', -4.5], ['2024-03-15', 'Payroll March', 2150], ['2024-02-28', 'Metro Pass', -89], ['2024-03-16', 'Grocery Market', -234.56],
    ] },
  },
];
