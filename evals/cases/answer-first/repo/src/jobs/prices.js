import { emptyReport, writeRows } from '../sync-rows.js';

export async function syncPrices(client, products) {
  const report = emptyReport();
  const rows = products.map(({ sku, price }) => ({ id: sku, cents: Math.round(price * 100), currency: 'EUR' }));
  await writeRows(client, 'prices', rows, report);
  return report;
}
