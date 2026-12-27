import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseEntries } from '../src/entries.ts';

const HEADER = 'date,client,project,start,end,note';

test('reads quoted notes and the hours worked', () => {
  assert.deepEqual(parseEntries(`${HEADER}\n2026-03-03,Northwind,Website,08:45,11:00,"Review, then ""fixes"""\n`), [
    { date: '2026-03-03', client: 'Northwind', project: 'Website', minutes: 135, note: 'Review, then "fixes"' },
  ]);
});

test('counts work past midnight', () => {
  const [entry] = parseEntries(`${HEADER}\n2026-03-05,Northwind,Hosting,22:30,00:45,\n`);
  assert.equal(entry.minutes, 135);
});

test('keeps the first spelling of a client', () => {
  const entries = parseEntries(`${HEADER}\n2026-03-02,Harbor Books,Sync,09:00,10:00,\n2026-03-03,harbor books ,Sync,09:00,10:00,\n`);
  assert.deepEqual(entries.map(entry => entry.client), ['Harbor Books', 'Harbor Books']);
});

test('says which line is broken', () => {
  assert.throws(() => parseEntries(`${HEADER}\n2026-03-02,Northwind,Website\n`), /Line 2 has 3 columns/u);
  assert.throws(() => parseEntries('day,who\n'), /Expected the columns/u);
});
