import { toDay } from './dates.js';
import { parseMoney } from './money.js';

const optionalMoney = text => (text ? parseMoney(text) : 0);

function buildReport(name, records, options, { keyOf, dayField, isAfter, amountOf, round = Math.round, direction = -1 }) {
  const { from, to, depot, limit } = options;
  const groups = new Map();
  for (const record of records) {
    const key = keyOf(record);
    const day = toDay(record[dayField]);
    if (!key || (from && day < from) || (to && isAfter(day, to)) || (depot && record.depot !== depot)) continue;
    const quantity = Number(record.quantity);
    const group = groups.get(key) ?? { key, count: 0, quantity: 0, total: 0, depots: new Set() };
    group.count += 1;
    group.quantity += quantity;
    group.total += amountOf(record, quantity);
    groups.set(key, group.depots.add(record.depot) && group);
  }
  const rows = [...groups.values()]
    .map(({ depots, ...group }) => ({ ...group, average: round(group.total / group.count), depots: [...depots].sort().join(' ') }))
    .sort((left, right) => direction * (left.total - right.total) || (left.key < right.key ? -1 : 1));
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  return { name, rows: rows.slice(0, limit), total, groups: rows.length };
}

export const salesReport = (records, options = {}) => buildReport('sales', records, options, {
  keyOf: record => record.sku,
  dayField: 'sold_at',
  isAfter: (day, to) => day > to,
  amountOf: (record, quantity) => quantity * parseMoney(record.price) - optionalMoney(record.discount),
});

export const refundsReport = (records, options = {}) => buildReport('refunds', records, options, {
  keyOf: record => record.status === 'approved' && record.sku,
  dayField: 'refunded_at',
  isAfter: (day, to) => day > to,
  amountOf: (record, quantity) => 0 - quantity * parseMoney(record.price),
  direction: 1,
});

export const purchasesReport = (records, options = {}) => buildReport('purchases', records, options, {
  keyOf: record => record.supplier || 'unknown',
  dayField: 'ordered_at',
  isAfter: (day, to) => day >= to,
  amountOf: (record, quantity) => quantity * parseMoney(record.cost) + optionalMoney(record.shipping),
  round: Math.floor,
});
