import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toCsv } from '../src/export.mjs';
import { parseJob } from '../src/job.mjs';
import { toText } from '../src/print.mjs';
import { buildQuote } from '../src/quote.mjs';

const quote = buildQuote(parseJob({
  number: 'Q-7',
  lines: [{ text: 'Shelf, 90 cm', quantity: 2, unit: 24.5 }, { text: 'Paint', quantity: 1, unit: 10, vat: 9 }],
}));

test('CSV has one row per line and quotes commas', () => {
  const [header, first, second] = toCsv(quote).split('\n');
  assert.equal(header, 'quote,text,quantity,unit,total,vat');
  assert.equal(first, 'Q-7,"Shelf, 90 cm",2,24.50,49.00,23%');
  assert.equal(second, 'Q-7,Paint,1,10.00,10.00,9%');
});

test('text leaves the deposit out when there is none', () => {
  assert.doesNotMatch(toText(quote), /Deposit/u);
});

test('jobs with an unknown VAT rate are refused', () => {
  assert.throws(() => parseJob({ number: 'Q-8', lines: [{ text: 'Paint', quantity: 1, unit: 1, vat: 12 }] }), /unknown VAT rate 12/u);
});
