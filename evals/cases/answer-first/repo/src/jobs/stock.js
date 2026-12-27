import { emptyReport, findChanged, writeRows } from '../sync-rows.js';

export async function syncStock(client, counts) {
  const report = emptyReport();
  const totals = new Map();
  for (const { sku, count } of counts) totals.set(sku, (totals.get(sku) ?? 0) + count);
  const rows = [...totals].map(([id, count]) => ({ id, count }));
  const changed = await findChanged(client, 'stock', rows, report);
  await writeRows(client, 'stock', changed, report);
  return report;
}
