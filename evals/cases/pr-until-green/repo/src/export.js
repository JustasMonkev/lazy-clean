import { toHours } from './report.js';

const COLUMNS = ['day', 'start', 'end', 'project', 'hours', 'note'];
const cell = value => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

export function toCsv(entries) {
  const rows = entries.map(entry => ({ ...entry, hours: toHours(entry.minutes) }));
  return [COLUMNS.join(','), ...rows.map(row => COLUMNS.map(name => cell(row[name])).join(','))].join('\n');
}
