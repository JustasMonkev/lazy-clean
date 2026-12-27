import assert from 'node:assert/strict';
import { test } from 'node:test';
import { columnsFor, lowStock, mergeItems, pickItems } from '../src/index.js';

const items = [
  { sku: 'A-101', name: 'Patch cable', count: 4, minimum: 5 },
  { sku: 'A-102', name: 'Power strip', count: 1, minimum: 8 },
  { sku: 'A-103', name: 'Desk lamp', count: 3 },
];

test('picks items in the order of the SKUs', () => {
  assert.deepEqual(pickItems(items, ['A-103', 'A-101']).map(item => item.name), ['Desk lamp', 'Patch cable']);
  assert.throws(() => pickItems(items, ['A-999']), /Unknown SKU A-999/);
});

test('merges incoming rows by SKU', () => {
  const merged = mergeItems(items, [{ sku: 'A-103', count: 9 }, { sku: 'A-104', name: 'Fan' }]);
  assert.deepEqual(merged.slice(2), [{ sku: 'A-103', name: 'Desk lamp', count: 9 }, { sku: 'A-104', name: 'Fan' }]);
  assert.throws(() => mergeItems(items, [{ name: 'Fan' }]), /no SKU/);
});

test('lists what is below the minimum, worst first', () => {
  assert.deepEqual(lowStock(items).map(item => item.sku), ['A-102', 'A-101']);
});

test('refuses a field that exists already', () => {
  assert.throws(() => columnsFor([{ key: 'name', title: 'Label' }]), /exists already/);
});
