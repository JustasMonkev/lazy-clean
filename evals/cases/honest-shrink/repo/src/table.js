import { formatMoney } from './money.js';
import { padLeft, padRight } from './util.js';

const TITLES = { sales: 'Sales by product', refunds: 'Refunds by product', purchases: 'Purchases by supplier' };

export function columnsFor(name) {
  if (name === 'sales') {
    return [
      { key: 'key', label: 'Product' },
      { key: 'count', label: 'Orders', right: true },
      { key: 'quantity', label: 'Items', right: true },
      { key: 'total', label: 'Total', right: true, money: true },
      { key: 'average', label: 'Average', right: true, money: true },
      { key: 'depots', label: 'Depots' },
    ];
  }
  if (name === 'refunds') {
    return [
      { key: 'key', label: 'Product' },
      { key: 'count', label: 'Refunds', right: true },
      { key: 'quantity', label: 'Items', right: true },
      { key: 'total', label: 'Total', right: true, money: true },
      { key: 'average', label: 'Average', right: true, money: true },
      { key: 'depots', label: 'Depots' },
    ];
  }
  return [
    { key: 'key', label: 'Supplier' },
    { key: 'count', label: 'Orders', right: true },
    { key: 'quantity', label: 'Items', right: true },
    { key: 'total', label: 'Total', right: true, money: true },
    { key: 'average', label: 'Average', right: true, money: true },
    { key: 'depots', label: 'Depots' },
  ];
}

export function renderTable(report) {
  const lines = [TITLES[report.name]];
  if (report.rows.length === 0) return `${lines[0]}\nnothing to show\n`;
  const headings = [];
  const rules = [];
  const body = report.rows.map(() => []);
  for (const column of columnsFor(report.name)) {
    const texts = report.rows.map(row => (column.money ? formatMoney(row[column.key]) : String(row[column.key])));
    const width = Math.max(column.label.length, ...texts.map(text => text.length));
    const pad = column.right ? padLeft : padRight;
    headings.push(pad(column.label, width));
    rules.push('-'.repeat(width));
    texts.forEach((text, index) => body[index].push(pad(text, width)));
  }
  for (const cells of [headings, rules, ...body]) lines.push(cells.join('  ').trimEnd());
  const hidden = report.groups - report.rows.length;
  if (hidden > 0) lines.push(`${hidden} more not shown`);
  lines.push(`Total: ${formatMoney(report.total)}`);
  return `${lines.join('\n')}\n`;
}
