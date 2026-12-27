import { isEmpty } from './util.js';

function readRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character !== '"') {
        field += character;
      } else if (text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = false;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n') {
      rows.push([...row, field]);
      row = [];
      field = '';
    } else if (character !== '\r') {
      field += character;
    }
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

export function parseCsv(text) {
  const [header = [], ...rows] = readRows(text.replace(/^\uFEFF/, ''));
  const names = header.map(name => name.trim().toLowerCase());
  return rows
    .filter(row => row.length > 1 || row[0] !== '')
    .map(row => Object.fromEntries(names.map((name, column) => [name, (row[column] ?? '').trim()])));
}

function quote(value) {
  if (isEmpty(value)) return '';
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(columns, rows) {
  const lines = [columns.map(column => quote(column.label))];
  for (const row of rows) lines.push(columns.map(column => quote(row[column.key])));
  return lines.map(cells => `${cells.join(',')}\n`).join('');
}
