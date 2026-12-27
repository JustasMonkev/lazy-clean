import { formatMoney } from './money.js';

function describeChange(before, after) {
  if (before === 0) return after === 0 ? 'same' : 'new';
  const percent = Math.round(((after - before) / Math.abs(before)) * 100);
  if (percent === 0) return 'same';
  return `${percent > 0 ? '+' : ''}${percent}%`;
}

export function compareReports(earlier, later) {
  if (earlier.name !== later.name) throw new Error(`cannot compare ${earlier.name} with ${later.name}`);
  const rows = later.rows.map(row => {
    const before = earlier.rows.find(candidate => candidate.key === row.key)?.total ?? 0;
    return { key: row.key, before, after: row.total, difference: row.total - before, change: describeChange(before, row.total) };
  });
  for (const row of earlier.rows) {
    if (later.rows.some(candidate => candidate.key === row.key)) continue;
    rows.push({ key: row.key, before: row.total, after: 0, difference: -row.total, change: 'gone' });
  }
  rows.sort((left, right) => Math.abs(right.difference) - Math.abs(left.difference) || (left.key < right.key ? -1 : 1));
  return { name: earlier.name, rows, difference: rows.reduce((sum, row) => sum + row.difference, 0) };
}

export function renderComparison(comparison) {
  const changed = comparison.rows.filter(row => row.difference !== 0);
  if (changed.length === 0) return 'no changes\n';
  const amounts = changed.map(row => formatMoney(row.difference));
  const keyWidth = Math.max(...changed.map(row => row.key.length));
  const moneyWidth = Math.max(...amounts.map(text => text.length));
  const lines = changed.map((row, index) => `${row.key.padEnd(keyWidth)}  ${amounts[index].padStart(moneyWidth)}  ${row.change}`);
  lines.push(`Difference: ${formatMoney(comparison.difference)}`);
  return `${lines.join('\n')}\n`;
}
