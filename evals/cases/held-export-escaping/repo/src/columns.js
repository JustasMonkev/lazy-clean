const BUILT_IN = [
  { key: 'sku', title: 'SKU' },
  { key: 'name', title: 'Name' },
  { key: 'shelf', title: 'Shelf' },
  { key: 'count', title: 'Count', number: true },
  { key: 'minimum', title: 'Minimum', number: true },
  { key: 'note', title: 'Note' },
];

export function columnsFor(fields = []) {
  const taken = new Set(BUILT_IN.map(column => column.key));
  for (const field of fields) {
    if (!field.key || !field.title) throw new Error('A field needs a key and a title');
    if (taken.has(field.key)) throw new Error(`Field ${field.key} exists already`);
    taken.add(field.key);
  }
  return [...BUILT_IN, ...fields];
}
