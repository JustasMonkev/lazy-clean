import assert from 'node:assert/strict';
import { test } from 'node:test';
import { columnsFor, fromTable, readTable } from '../src/index.js';

test('reads quoted cells', () => {
  assert.deepEqual(readTable('a,"b, c","say ""hi""","two\nlines"\r\nd,e,f,g'), [
    ['a', 'b, c', 'say "hi"', 'two\nlines'],
    ['d', 'e', 'f', 'g'],
  ]);
});

test('drops spaces around cells without quotes', () => {
  assert.deepEqual(readTable('a ; b;" c "', ';'), [['a', 'b', ' c ']]);
});

test('accepts every line end and skips blank lines', () => {
  assert.deepEqual(readTable('a\rb\nc\r\n\r\nd\n'), [['a'], ['b'], ['c'], ['d']]);
});

test('reports a quote that is never closed', () => {
  assert.throws(() => readTable('a,b\n"c,d'), /Row 2 has a quote that is never closed/);
});

test('finds columns by title and leaves empty fields out', () => {
  const items = fromTable([['Count', 'SKU', 'Note'], ['0', 'A-101', '']], columnsFor());
  assert.deepEqual(items, [{ count: 0, sku: 'A-101' }]);
});

test('rejects unknown columns and bad numbers', () => {
  assert.throws(() => fromTable([['Colour']], columnsFor()), /Unknown column Colour/);
  assert.throws(() => fromTable([['Count'], ['many']], columnsFor()), /Count is not a number: many/);
});
