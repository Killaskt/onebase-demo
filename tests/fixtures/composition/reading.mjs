// Composition fixture (Phase 1b): a reading list with a card per book being read: pages stepper, finished toggle,
// stamp the finish date (hidden by `when` once stamped), delete with undo. Library list and add form around it.
export const READING = {
  name: 'Reading', icon: '📚', color: '#7048e8', description: 'A card per book with progress (composition fixture)', minVersion: '0.4.1',
  needs: [
    { slot: 'books', label: 'Books', access: 'delete',
      columns: [{ key: 'title', kind: 'text' }, { key: 'author', kind: 'text' }, { key: 'status', kind: 'text' }, { key: 'pages_read', kind: 'number' }, { key: 'finished', kind: 'boolean' }, { key: 'finished_at', kind: 'datetime' }] },
  ],
  tabs: [{ screen: 'home', label: 'Reading', icon: '📖' }, { screen: 'library', label: 'Library', icon: '📚' }],
  screens: [
    { id: 'home', title: 'Reading', blocks: [
      { type: 'stats', slot: 'books', items: [{ label: 'Books', agg: 'count' }, { label: 'Most pages read', agg: 'max', col: 'pages_read' }] },
      { type: 'collection', slot: 'books', title: 'Reading now', where: [{ col: 'status', op: 'eq', value: 'Reading' }], sort: { col: 'title', dir: 'asc' }, empty: 'Nothing in progress. Add a book.',
        template: { type: 'card', title: '$row.title', subtitle: '$row.author', value: '$row.pages_read', children: [
          { type: 'stepper', col: 'pages_read', label: 'pages', step: 10, min: 0, max: 9999 },
          { type: 'toggle', col: 'finished' },
          { type: 'action', label: 'Finished today', op: 'stamp', target: 'row', cols: ['finished_at'], style: 'secondary', when: { col: 'finished_at', op: 'empty' } },
          { type: 'action', label: 'Remove', op: 'delete', target: 'row', style: 'link' },
        ] } },
      { type: 'form', slot: 'books', title: 'Add a book', submit: 'Add book', fields: [
        { col: 'title', label: 'Title', placeholder: 'Dune' },
        { col: 'author', label: 'Author', suggest: true },
        { col: 'status', label: 'Status', options: ['Want to read', 'Reading', 'Finished'] },
      ] },
    ] },
    { id: 'library', title: 'Library', blocks: [
      { type: 'filter', slot: 'books', col: 'status' },
      { type: 'list', slot: 'books', rule: true, edit: true, cols: { title: 'title', subtitle: 'author', value: 'status' }, sort: { col: 'title', dir: 'asc' }, limit: 100 },
    ] },
  ],
};
