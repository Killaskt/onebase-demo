// Composition fixture (Phase 1b): a packing list. Toggle lines grouped by category (groupBy + groupTemplate + $group),
// a form to add items, delete with undo. One flat table: no refs, no flows.
export const PACKING = {
  name: 'Packing List', icon: '🧳', color: '#1c7ed6', description: 'Tick things off as you pack (composition fixture)', minVersion: '0.4.1',
  needs: [
    { slot: 'items', label: 'Items', access: 'delete',
      columns: [{ key: 'name', kind: 'text' }, { key: 'category', kind: 'text' }, { key: 'qty', kind: 'number' }, { key: 'packed', kind: 'boolean' }] },
  ],
  screens: [
    { id: 'home', title: 'Packing', blocks: [
      { type: 'stats', slot: 'items', items: [{ label: 'Items', agg: 'count' }, { label: 'Most of one thing', agg: 'max', col: 'qty' }] },
      { type: 'collection', slot: 'items', groupBy: 'category', sort: { col: 'name', dir: 'asc' }, limit: 50, empty: 'Nothing to pack yet. Add an item below.',
        groupTemplate: { type: 'card', title: '$group', children: [
          { type: 'action', label: '+ Item', op: 'insert', target: 'items', style: 'link', set: { name: 'New item', category: '$group', qty: 1, packed: 0 } },
        ] },
        template: { type: 'line', title: '$row.name', value: '$row.qty', children: [
          { type: 'toggle', col: 'packed' },
          { type: 'action', label: 'Remove', op: 'delete', target: 'row', style: 'link' },
        ] } },
      { type: 'form', slot: 'items', title: 'Add an item', submit: 'Add item', fields: [
        { col: 'name', label: 'Item', placeholder: 'Passport', suggest: true },
        { col: 'category', label: 'Category', options: ['Clothes', 'Toiletries', 'Documents', 'Tech', 'Other'] },
        { col: 'qty', label: 'How many', min: 1 },
      ] },
    ] },
  ],
};
