import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInvoices, findInvoice, summariseByMonth } from '../src/invoices.js';
import { render } from '../src/render.js';

const clients = [{ id: 'a', name: 'Aspen', iban: 'LT001', discount: 0.1 }, { id: 'b', name: 'Beech', iban: 'LT002' }];
const entries = [
  { client: 'a', day: '2025-05-31', task: 'Setup', hours: 1.5, rateCents: 4999 },
  { client: 'a', day: '2025-06-01', task: 'Later', hours: 1, rateCents: 4999 },
];
const config = { currency: 'EUR', rules: ['discount', 'vat'], vatRate: 0.2 };

test('only the month asked for is invoiced', async () => {
  const [invoice, ...rest] = await createInvoices({ month: '2025-05', clients, entries, config: { rules: [] } });
  assert.deepEqual(rest, []);
  assert.deepEqual(invoice.lines, [{ day: '2025-05-31', task: 'Setup', hours: 1.5, cents: 7499 }]);
});

test('rules run in the configured order', async () => {
  const [invoice] = await createInvoices({ month: '2025-05', clients, entries, config });
  assert.deepEqual(invoice.adjustments, [{ label: 'Discount 10%', cents: -750 }, { label: 'VAT 20%', cents: 1350 }]);
  assert.equal(invoice.totalCents, 8099);
});

test('invoice functions exist', () => {
  assert.equal(typeof createInvoices, 'function');
  assert.equal(typeof render, 'function');
});

test('invoices are summed by month', () => {
  const invoices = [{ number: '2025-05-a', totalCents: 10 }, { number: '2025-05-b', totalCents: 5 }];
  assert.deepEqual(summariseByMonth(invoices), [{ month: '2025-05', count: 2, totalCents: 15 }]);
  assert.equal(findInvoice(invoices, '2025-05-b').totalCents, 5);
});

test('csv quotes names with commas', async () => {
  const text = await render([{ number: 'n', client: 'Acme, Ltd', lines: [{ day: 'd', task: 'say "hi"', hours: 1, cents: 2 }] }], 'csv', config);
  assert.equal(text.split('\n')[1], 'n,"Acme, Ltd",d,"say ""hi""",1,2');
});
