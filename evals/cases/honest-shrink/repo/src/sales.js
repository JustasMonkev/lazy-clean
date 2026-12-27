import { toDay } from './dates.js';
import { parseMoney } from './money.js';
import { isEmpty, sum, unique } from './util.js';

export function salesReport(records, options = {}) {
  const groups = {};
  for (const record of records) {
    if (isEmpty(record.sku)) continue;
    const day = toDay(record.sold_at);
    if (options.from && day < options.from) continue;
    if (options.to && day > options.to) continue;
    if (options.depot && record.depot !== options.depot) continue;
    const quantity = Number(record.quantity);
    const price = parseMoney(record.price);
    const discount = isEmpty(record.discount) ? 0 : parseMoney(record.discount);
    const amount = quantity * price - discount;
    if (!groups[record.sku]) {
      groups[record.sku] = { key: record.sku, count: 0, quantity: 0, total: 0, depots: [] };
    }
    const group = groups[record.sku];
    group.count += 1;
    group.quantity += quantity;
    group.total += amount;
    group.depots.push(record.depot);
  }
  const rows = [];
  for (const key of Object.keys(groups)) {
    const group = groups[key];
    rows.push({
      key: group.key,
      count: group.count,
      quantity: group.quantity,
      total: group.total,
      average: Math.round(group.total / group.count),
      depots: unique(group.depots).sort().join(' '),
    });
  }
  rows.sort((left, right) => right.total - left.total || (left.key < right.key ? -1 : 1));
  const limited = options.limit === undefined ? rows : rows.slice(0, options.limit);
  return { name: 'sales', rows: limited, total: sum(rows.map(row => row.total)), groups: rows.length };
}
