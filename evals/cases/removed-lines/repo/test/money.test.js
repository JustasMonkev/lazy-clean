import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertCurrency, formatMoney, parseMoney } from '../src/money.js';

test('money is printed with two decimals', () => {
  assert.equal(formatMoney(1205, 'EUR'), '12.05 EUR');
  assert.equal(formatMoney(-90, 'EUR'), '-0.90 EUR');
});

test('money is parsed with a dot or a comma', () => {
  assert.deepEqual(parseMoney('12,5 USD'), { cents: 1250, currency: 'USD' });
  assert.throws(() => parseMoney('twelve'), TypeError);
});

test('currencies are converted', () => {
  assert.equal(convertCurrency(1000, 'EUR', 'USD'), 1090);
  assert.throws(() => convertCurrency(1000, 'EUR', 'XYZ'), RangeError);
});
