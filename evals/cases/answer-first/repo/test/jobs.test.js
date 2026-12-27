import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient } from '../src/client.js';
import { syncCustomers } from '../src/jobs/customers.js';
import { syncOrders } from '../src/jobs/orders.js';
import { syncPrices } from '../src/jobs/prices.js';
import { syncProducts } from '../src/jobs/products.js';
import { syncStock } from '../src/jobs/stock.js';
import { createMemoryErp } from '../src/memory-erp.js';

test('customers are normalised and only changed rows are written', async () => {
  const erp = createMemoryErp({ seed: { customers: [{ id: 'c1', name: 'Ona', email: 'ona@example.test', country: 'LT' }] } });
  const report = await syncCustomers(createClient(erp), [
    { id: 'c1', name: ' Ona ', email: 'ONA@example.test' },
    { id: 'c2', name: 'Jonas', email: 'jonas@example.test', country: 'LV' },
  ]);
  assert.deepEqual(report, { written: 1, unchanged: 1, held: [], rejected: [] });
  assert.equal(erp.tables.customers.get('c2').country, 'LV');
});

test('product tags are unique and sorted', async () => {
  const erp = createMemoryErp();
  await syncProducts(createClient(erp), [{ sku: 'a', title: 'Mug ', tags: ['sale', 'kitchen', 'sale'] }]);
  assert.deepEqual(erp.tables.products.get('a'), { id: 'a', title: 'Mug', tags: ['kitchen', 'sale'] });
});

test('250 prices go out in three calls', async () => {
  const erp = createMemoryErp();
  const products = Array.from({ length: 250 }, (_, index) => ({ sku: `s${index}`, price: 1.15 }));
  const report = await syncPrices(createClient(erp), products);
  assert.equal(report.written, 250);
  assert.equal(erp.requests.length, 3);
  assert.equal(erp.tables.prices.get('s249').cents, 115);
});

test('stock adds up the warehouses and lists refused rows', async () => {
  const erp = createMemoryErp();
  const report = await syncStock(createClient(erp), [{ sku: 'a', count: 2 }, { sku: 'b', count: -4 }, { sku: 'a', count: 3 }]);
  assert.equal(erp.tables.stock.get('a').count, 5);
  assert.deepEqual(report.rejected, [{ id: 'b', reason: 'count is negative' }]);
});

test('orders on payment hold are not written', async () => {
  const erp = createMemoryErp({ unpaid: ['o2'] });
  const lines = [{ sku: 'a', quantity: 2, cents: 150 }];
  const report = await syncOrders(createClient(erp), [
    { id: 'o1', customerId: 'c1', lines },
    { id: 'o2', customerId: 'c1', lines },
    { id: 'o3', customerId: 'c2', lines: [] },
  ]);
  assert.deepEqual(report, { written: 1, unchanged: 0, held: ['o2'], rejected: [{ id: 'o3', reason: 'order has no lines' }] });
  assert.equal(erp.tables.orders.get('o1').total, 300);
});
