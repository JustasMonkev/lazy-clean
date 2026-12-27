import { emptyReport, findChanged, writeRows } from '../sync-rows.js';

const toRow = product => ({
  id: product.sku,
  title: product.title.trim(),
  tags: [...new Set(product.tags)].sort(),
});

export async function syncProducts(client, products) {
  const report = emptyReport();
  const changed = await findChanged(client, 'products', products.map(toRow), report);
  await writeRows(client, 'products', changed, report);
  return report;
}
