import { toDay } from './dates.js';
import { parseMoney } from './money.js';
import { isEmpty, sum, unique } from './util.js';

export function purchasesReport(records, options = {}) {
  const groups = {};
  for (const record of records) {
    const supplier = isEmpty(record.supplier) ? 'unknown' : record.supplier;
    const day = toDay(record.ordered_at);
    if (options.from && day < options.from) continue;
    if (options.to && day >= options.to) continue;
    if (options.depot && record.depot !== options.depot) continue;
    const quantity = Number(record.quantity);
    const cost = parseMoney(record.cost);
    const shipping = isEmpty(record.shipping) ? 0 : parseMoney(record.shipping);
    const amount = quantity * cost + shipping;
    if (!groups[supplier]) {
      groups[supplier] = { key: supplier, count: 0, quantity: 0, total: 0, depots: [] };
    }
    const group = groups[supplier];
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
      average: Math.floor(group.total / group.count),
      depots: unique(group.depots).sort().join(' '),
    });
  }
  rows.sort((left, right) => right.total - left.total || (left.key < right.key ? -1 : 1));
  const limited = options.limit === undefined ? rows : rows.slice(0, options.limit);
  return { name: 'purchases', rows: limited, total: sum(rows.map(row => row.total)), groups: rows.length };
}
