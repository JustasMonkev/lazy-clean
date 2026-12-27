import { IdIndex } from './ids.js';

export function linkEntries(entries) {
  const index = new IdIndex();
  entries.forEach((entry, position) => index.add(entry.fields.id, position));
  const parents = entries.map(entry => index.find(entry.fields.ref, at => entries[at].fields.id));
  return entries.map((entry, position) => {
    const path = new Set([position]);
    let last = position;
    while (parents[last] !== -1 && !path.has(parents[last])) {
      last = parents[last];
      path.add(last);
    }
    return { ...entry, depth: path.size - 1, root: entries[last].fields.id ?? null };
  });
}
