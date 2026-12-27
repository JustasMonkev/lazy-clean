import assert from 'node:assert/strict';
import { test } from 'node:test';
import { columnsFor, toCsv } from '../src/index.js';

const columns = columnsFor();
const cable = { sku: 'A-101', name: 'Patch cable', shelf: 'B2', count: 14, minimum: 5 };

test('writes a heading and a row for every item', () => {
  assert.equal(toCsv([cable], columns), 'SKU,Name,Shelf,Count,Minimum,Note\r\nA-101,Patch cable,B2,14,5,\r\n');
});

test('keeps a zero', () => {
  assert.match(toCsv([{ ...cable, count: 0 }], columns), /,B2,0,5,/);
});

test('quotes a cell that contains the delimiter', () => {
  assert.match(toCsv([{ ...cable, name: 'Patch cable, blue' }], columns), /A-101,"Patch cable, blue",B2/);
  assert.match(toCsv([{ ...cable, note: 'red; blue' }], columns, { delimiter: ';' }), /;5;"red; blue"/);
});

test('rejects a delimiter of more than one character', () => {
  assert.throws(() => toCsv([cable], columns, { delimiter: '||' }), /one character/);
});
