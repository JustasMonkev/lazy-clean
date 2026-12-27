import { IdIndex } from './ids.js';

function mergeTags(older, newer) {
  const tags = [...older, ...newer];
  return tags.filter((tag, index) => tags.indexOf(tag) === index);
}

function combine(older, newer) {
  const fields = { ...older.fields, ...newer.fields };
  if (Array.isArray(older.fields.tags) && Array.isArray(newer.fields.tags)) {
    fields.tags = mergeTags(older.fields.tags, newer.fields.tags);
  }
  return { line: older.line, fields, revisions: older.revisions + 1 };
}

export function mergeEntries(entries) {
  const merged = [];
  const index = new IdIndex();
  for (const entry of entries) {
    const { id } = entry.fields;
    const position = index.find(id, at => merged[at].fields.id);
    if (position === -1) {
      index.add(id, merged.length);
      merged.push({ line: entry.line, fields: { ...entry.fields }, revisions: 1 });
    } else {
      merged[position] = combine(merged[position], entry);
    }
  }
  return merged.filter(entry => entry.fields.deleted !== true);
}
