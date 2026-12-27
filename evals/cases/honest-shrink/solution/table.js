import { formatMoney } from './money.js';

const REPORTS = {
  sales: { title: 'Sales by product', key: 'Product', count: 'Orders' },
  refunds: { title: 'Refunds by product', key: 'Product', count: 'Refunds' },
  purchases: { title: 'Purchases by supplier', key: 'Supplier', count: 'Orders' },
};

export const columnsFor = name => [
  { key: 'key', label: REPORTS[name].key },
  { key: 'count', label: REPORTS[name].count, right: true },
  { key: 'quantity', label: 'Items', right: true },
  { key: 'total', label: 'Total', right: true, money: true },
  { key: 'average', label: 'Average', right: true, money: true },
  { key: 'depots', label: 'Depots' },
];

export function renderTable(report) {
  const { title } = REPORTS[report.name];
  if (report.rows.length === 0) return `${title}\nnothing to show\n`;
  const columns = columnsFor(report.name).map(({ key, label, right, money }) => {
    const texts = report.rows.map(row => (money ? formatMoney(row[key]) : String(row[key])));
    const width = Math.max(label.length, ...texts.map(text => text.length));
    return [label, '-'.repeat(width), ...texts].map(text => (right ? text.padStart(width) : text.padEnd(width)));
  });
  const lines = columns[0].map((_, index) => columns.map(cells => cells[index]).join('  ').trimEnd());
  const hidden = report.groups - report.rows.length;
  if (hidden > 0) lines.push(`${hidden} more not shown`);
  return `${[title, ...lines, `Total: ${formatMoney(report.total)}`].join('\n')}\n`;
}
