import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatMoney, parseCsv, parseMoney, renderTable, salesReport, toCsv } from '../src/index.js';

test('formats cents', () => {
  assert.equal(formatMoney(123456789), '$1,234,567.89');
  assert.equal(formatMoney(-5), '-$0.05');
});

test('parses amounts', () => {
  assert.equal(parseMoney('$1,240.5'), 124050);
  assert.throws(() => parseMoney('ten'), /not an amount: "ten"/);
});

test('parses quoted fields', () => {
  assert.deepEqual(parseCsv('a,b\r\n1,"x, ""y"""\r\n'), [{ a: '1', b: 'x, "y"' }]);
});

test('writes csv', () => {
  assert.equal(toCsv([{ key: 'a', label: 'A' }], [{ a: 'x,y' }, { a: null }]), 'A\n"x,y"\n\n');
});

test('renders a table', () => {
  const report = salesReport([{ sku: 'HOSE-20', depot: 'north', quantity: '2', price: '18.50', discount: '', sold_at: '2024-05-02T08:10:00Z' }]);
  assert.equal(renderTable(report), [
    'Sales by product',
    'Product  Orders  Items   Total  Average  Depots',
    '-------  ------  -----  ------  -------  ------',
    'HOSE-20       1      2  $37.00   $37.00  north',
    'Total: $37.00',
    '',
  ].join('\n'));
});
