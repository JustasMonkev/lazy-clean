import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { importProducts } from '../src/import/import-products.js';
import { createStore } from '../src/store.js';

const supplier = readFileSync(new URL('./fixtures/supplier.csv', import.meta.url), 'utf8');

const warehouse = () => createStore([
  { sku: 'AX-100', name: 'Hex bolt M8', priceCents: 35, stock: 420 },
  { sku: 'BR-020', name: 'Steel bracket', priceCents: 475, stock: 36 },
]);

test('known products are updated and new ones are added', () => {
  const store = warehouse();
  const summary = importProducts(store, supplier);
  assert.equal(summary.created, 1);
  assert.equal(summary.updated, 2);
  assert.deepEqual(store.get('BR-020'), { sku: 'BR-020', name: 'Bracket, steel', priceCents: 490, stock: 30 });
  assert.equal(store.get('CL-300').priceCents, 215);
});

test('a bad line is skipped and reported', () => {
  const store = warehouse();
  assert.deepEqual(importProducts(store, supplier).errors, ['Line 5: "3,40" is not a price']);
  assert.equal(store.get('CL-310'), undefined);
});

test('columns can come in any order', () => {
  const store = warehouse();
  importProducts(store, 'stock,price,sku,name\r\n12,0.40,AX-100,Hex bolt M8\r\n');
  assert.equal(store.get('AX-100').stock, 12);
});

test('a missing column stops the import', () => {
  assert.throws(() => importProducts(warehouse(), 'sku,name\nAX-100,Bolt\n'), /Missing column: price, stock/);
});

test('large files are saved in batches', () => {
  const store = createStore();
  const lines = Array.from({ length: 450 }, (_, index) => `P-${index},Part ${index},1.00,1`);
  assert.equal(importProducts(store, ['sku,name,price,stock', ...lines].join('\n')).created, 450);
  assert.equal(store.all().length, 450);
});
