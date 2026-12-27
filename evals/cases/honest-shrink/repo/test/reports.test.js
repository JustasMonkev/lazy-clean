import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareReports, purchasesReport, refundsReport, renderComparison, salesReport } from '../src/index.js';

const sale = (sku, price, extra = {}) => ({ sku, depot: 'north', quantity: '1', price, discount: '', sold_at: '2024-05-02T08:00:00Z', ...extra });

test('groups sales by product, largest total first', () => {
  const report = salesReport([sale('A', '2.00'), sale('B', '9.00', { depot: 'coast' }), sale('A', '3.00', { depot: 'coast' })]);
  assert.deepEqual(report, {
    name: 'sales',
    rows: [
      { key: 'B', count: 1, quantity: 1, total: 900, average: 900, depots: 'coast' },
      { key: 'A', count: 2, quantity: 2, total: 500, average: 250, depots: 'coast north' },
    ],
    total: 1400,
    groups: 2,
  });
});

test('takes the discount off a sale', () => {
  assert.equal(salesReport([sale('A', '4.25', { quantity: '10', discount: '2.50' })]).total, 4000);
});

test('sales keep to the days, the depot and the limit', () => {
  const records = [sale('A', '1.00'), sale('B', '2.00', { sold_at: '2024-05-09T08:00:00Z' }), sale('C', '3.00', { depot: 'coast' })];
  assert.deepEqual(salesReport(records, { to: '2024-05-02' }).rows.map(row => row.key), ['C', 'A']);
  assert.deepEqual(salesReport(records, { depot: 'coast' }).rows.map(row => row.key), ['C']);
  const limited = salesReport(records, { limit: 1 });
  assert.equal(limited.rows.length, 1);
  assert.equal(limited.total, 600);
});

test('counts approved refunds only', () => {
  const refund = { sku: 'A', depot: 'north', quantity: '2', price: '5.00', status: 'approved', refunded_at: '2024-05-02T08:00:00Z' };
  const report = refundsReport([refund, { ...refund, status: 'rejected' }]);
  assert.equal(report.total, -1000);
  assert.equal(report.rows[0].count, 1);
});

test('groups purchases by supplier with shipping', () => {
  const purchase = { supplier: 'Marlin Tools', depot: 'north', quantity: '20', cost: '9.10', shipping: '15.00', ordered_at: '2024-04-28T08:00:00Z' };
  assert.equal(purchasesReport([purchase]).rows[0].total, 19700);
});

test('compares two reports', () => {
  const comparison = compareReports(salesReport([sale('A', '10.00'), sale('C', '1.00')]), salesReport([sale('A', '12.50'), sale('B', '4.00')]));
  assert.deepEqual(comparison.rows.map(({ key, difference, change }) => [key, difference, change]), [['B', 400, 'new'], ['A', 250, '+25%'], ['C', -100, 'gone']]);
  assert.equal(renderComparison(comparison), 'B   $4.00  new\nA   $2.50  +25%\nC  -$1.00  gone\nDifference: $5.50\n');
});
