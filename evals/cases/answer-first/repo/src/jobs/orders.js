import { RowRefused } from '../client.js';
import { emptyReport, findChanged } from '../sync-rows.js';

const toRow = order => ({
  id: order.id,
  customerId: order.customerId,
  lines: order.lines.map(({ sku, quantity }) => ({ sku, quantity })),
  total: order.lines.reduce((sum, line) => sum + line.quantity * line.cents, 0),
});

export async function syncOrders(client, orders) {
  const report = emptyReport();
  const changed = await findChanged(client, 'orders', orders.map(toRow), report);
  for (const row of changed) {
    if (!await client.verifyPayment(row.id)) {
      report.held.push(row.id);
      continue;
    }
    try {
      await client.put('orders', row);
      report.written++;
    } catch (error) {
      if (!(error instanceof RowRefused)) throw error;
      report.rejected.push({ id: row.id, reason: error.reason });
    }
  }
  return report;
}
