import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatCents, toCents } from '../src/money.js';
import { createStore, MAX_BATCH } from '../src/store.js';

test('saving a known product changes only the given fields', () => {
  const store = createStore([{ sku: 'A', name: 'Bolt', priceCents: 35, stock: 4 }]);
  store.save({ sku: 'A', priceCents: 40 });
  assert.deepEqual(store.get('A'), { sku: 'A', name: 'Bolt', priceCents: 40, stock: 4 });
});

test('products come back ordered by sku', () => {
  const store = createStore();
  store.saveMany([{ sku: 'B', name: 'b', priceCents: 1 }, { sku: 'A', name: 'a', priceCents: 1 }]);
  assert.deepEqual(store.all().map(product => product.sku), ['A', 'B']);
});

test('a batch has a size limit', () => {
  const batch = Array.from({ length: MAX_BATCH + 1 }, (_, index) => ({ sku: `S${index}` }));
  assert.throws(() => createStore().saveMany(batch), RangeError);
});

test('prices are exact in cents', () => {
  assert.equal(toCents('19.99'), 1999);
  assert.equal(toCents('4.1'), 410);
  assert.equal(formatCents(410), '4.10');
  for (const text of ['', '1,50', '-2', 'free']) assert.throws(() => toCents(text), RangeError);
});
