import { fromTable, readTable } from './files/read.js';

const TAB = '\t';

export function copyRows(items, columns, { headings = false } = {}) {
  const lines = items.map(item => columns.map(({ key }) => item[key] ?? ''));
  if (headings) lines.unshift(columns.map(({ title }) => title));
  return lines
    .map(line => line.map(entry => (`${entry}`.includes(TAB) ? `"${entry}"` : `${entry}`)).join(TAB))
    .join('\n');
}

export function pasteRows(text, columns) {
  const rows = readTable(text, TAB);
  const titles = columns.map(({ title }) => title);
  const withHeadings = rows[0]?.every(entry => titles.includes(entry));
  return fromTable(withHeadings ? rows : [titles, ...rows], columns);
}
