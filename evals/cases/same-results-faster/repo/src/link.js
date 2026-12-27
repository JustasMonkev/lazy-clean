import { sameId } from './ids.js';

const findParent = (entries, entry) => entries.find(other => sameId(other.fields.id, entry.fields.ref));

export function linkEntries(entries) {
  return entries.map(entry => {
    const path = [entry];
    let parent = findParent(entries, entry);
    while (parent && !path.includes(parent)) {
      path.push(parent);
      parent = findParent(entries, parent);
    }
    return { ...entry, depth: path.length - 1, root: path.at(-1).fields.id ?? null };
  });
}
