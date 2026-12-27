import { sameId } from './ids.js';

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
  let merged = [];
  for (const entry of entries) {
    const index = merged.findIndex(other => sameId(other.fields.id, entry.fields.id));
    if (index === -1) {
      merged = [...merged, { line: entry.line, fields: { ...entry.fields }, revisions: 1 }];
    } else {
      merged = merged.map((other, position) => (position === index ? combine(other, entry) : other));
    }
  }
  return merged.filter(entry => entry.fields.deleted !== true);
}
