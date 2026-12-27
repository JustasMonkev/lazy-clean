import { emptyReport, findChanged, writeRows } from '../sync-rows.js';

const toRow = customer => ({
  id: customer.id,
  name: customer.name.trim(),
  email: customer.email.trim().toLowerCase(),
  country: customer.country ?? 'LT',
});

export async function syncCustomers(client, customers) {
  const report = emptyReport();
  const changed = await findChanged(client, 'customers', customers.map(toRow), report);
  await writeRows(client, 'customers', changed, report);
  return report;
}
