import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toXml } from '../src/legacy/xml.js';

test('invoices are written as xml', () => {
  const xml = toXml([{
    number: '2025-03-acme',
    client: 'Acme & Sons',
    lines: [{ day: '2025-03-03', task: 'Import', hours: 2, cents: 13000 }],
    totalCents: 13000,
  }]);
  assert.match(xml, /<client>Acme &amp; Sons<\/client>/u);
  assert.match(xml, /<line day="2025-03-03">/u);
  assert.match(xml, /<total>13000<\/total>/u);
});
