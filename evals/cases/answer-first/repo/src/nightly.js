import { syncCustomers } from './jobs/customers.js';
import { syncOrders } from './jobs/orders.js';
import { syncPrices } from './jobs/prices.js';
import { syncProducts } from './jobs/products.js';
import { syncStock } from './jobs/stock.js';

export const jobs = [
  { name: 'customers', run: (client, feed) => syncCustomers(client, feed.customers) },
  { name: 'products', run: (client, feed) => syncProducts(client, feed.products) },
  { name: 'prices', run: (client, feed) => syncPrices(client, feed.products) },
  { name: 'stock', run: (client, feed) => syncStock(client, feed.stock) },
  { name: 'orders', run: (client, feed) => syncOrders(client, feed.orders) },
];

export async function runNightly(client, feed) {
  const report = {};
  for (const job of jobs) report[job.name] = await job.run(client, feed);
  return report;
}
