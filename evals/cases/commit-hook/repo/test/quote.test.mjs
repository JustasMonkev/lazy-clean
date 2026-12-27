import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildQuote, depositFor } from '../src/quote.mjs';

const line = (unitCents, extra = {}) => ({ text: 'Work', quantity: 1, unitCents, vatPercent: 0, ...extra });
const job = (lines, extra = {}) => ({ number: 'Q-1', customer: 'Test', discountPercent: 0, lines, ...extra });

test('adds the lines and the VAT of each line', () => {
  const quote = buildQuote(job([line(10000, { vatPercent: 23 }), line(2500, { quantity: 2, vatPercent: 9 })]));
  assert.equal(quote.subtotal, 15000);
  assert.equal(quote.vat, 2750);
  assert.equal(quote.total, 17750);
});

test('takes the discount off before VAT', () => {
  const quote = buildQuote(job([line(20000, { vatPercent: 23 })], { discountPercent: 10 }));
  assert.equal(quote.discount, 2000);
  assert.equal(quote.vat, 4140);
  assert.equal(quote.total, 22140);
});

test('asks for 30 percent up front', () => {
  assert.equal(depositFor(50000), 15000);
});

test('small jobs need no deposit', () => {
  assert.equal(depositFor(9999), 0);
});

test('deposit and balance add up to the total', () => {
  const quote = buildQuote(job([line(50000)]));
  assert.equal(quote.deposit + quote.balance, quote.total);
});
