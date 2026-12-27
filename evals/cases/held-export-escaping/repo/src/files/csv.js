const LINE_END = '\r\n';

function cell(value, delimiter) {
  const text = String(value ?? '');
  return text.includes(delimiter) ? `"${text}"` : text;
}

export function toCsv(items, columns, { delimiter = ',' } = {}) {
  if (delimiter.length !== 1) throw new Error('The delimiter must be one character');
  const headings = columns.map(column => column.title).join(delimiter);
  const rows = items.map(item => columns.map(column => cell(item[column.key], delimiter)).join(delimiter));
  return [headings, ...rows].join(LINE_END) + LINE_END;
}
