import assert from 'node:assert/strict';
import { test } from 'node:test';
import { columnsFor, copyRows, pasteRows } from '../src/index.js';

const columns = columnsFor([{ key: 'supplier', title: 'Supplier' }]);
const items = [
  { sku: 'A-101', name: 'Patch cable', shelf: 'B2', count: 14, minimum: 5, supplier: 'Northline' },
  { sku: 'A-102', name: 'Power strip', count: 0 },
];

test('copies rows with tabs between the cells', () => {
  assert.equal(copyRows(items, columns), 'A-101\tPatch cable\tB2\t14\t5\t\tNorthline\nA-102\tPower strip\t\t0\t\t\t');
});

test('adds headings on request', () => {
  assert.match(copyRows(items, columns, { headings: true }), /^SKU\tName\tShelf\tCount\tMinimum\tNote\tSupplier\nA-101\t/);
});

test('pastes rows with and without headings', () => {
  assert.deepEqual(pasteRows(copyRows(items, columns), columns), items);
  assert.deepEqual(pasteRows(copyRows(items, columns, { headings: true }), columns), items);
});
