import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatEuros, percentOf, plainEuros, toCents } from '../src/money.mjs';

test('reads euro amounts as cents', () => {
  assert.equal(toCents(38.5), 3850);
  assert.equal(toCents('19.99'), 1999);
  assert.throws(() => toCents('soon'), /not an amount/u);
});

test('percentages land on whole cents', () => {
  assert.equal(percentOf(999, 13.5), 135);
});

test('formats for people and for files', () => {
  assert.equal(formatEuros(123456), '1,234.56');
  assert.equal(formatEuros(-2870), '-28.70');
  assert.equal(plainEuros(123456), '1234.56');
});
