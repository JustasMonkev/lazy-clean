import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Entry } from '../src/entries.ts';
import { renderReport } from '../src/render.ts';
import { buildReport, inRange } from '../src/report.ts';

const entry = (date: string, client: string, project: string, minutes: number): Entry => ({ date, client, project, minutes, note: '' });

const entries = [
  entry('2026-03-03', 'Northwind', 'Website', 90),
  entry('2026-03-02', 'Harbor Books', 'Stock sync', 45),
  entry('2026-03-03', 'Northwind', 'Website', 30),
  entry('2026-03-03', 'Harbor Books', 'Stock sync', 15),
];

test('adds up each day in date order', () => {
  assert.deepEqual(buildReport(entries), {
    minutes: 180,
    days: [
      { date: '2026-03-02', minutes: 45, lines: [{ client: 'Harbor Books', project: 'Stock sync', minutes: 45 }] },
      {
        date: '2026-03-03',
        minutes: 135,
        lines: [
          { client: 'Northwind', project: 'Website', minutes: 120 },
          { client: 'Harbor Books', project: 'Stock sync', minutes: 15 },
        ],
      },
    ],
  });
});

test('includes both ends of the range', () => {
  assert.equal(inRange(entries, { from: '2026-03-03' }).length, 3);
  assert.equal(inRange(entries, { to: '2026-03-02' }).length, 1);
  assert.equal(inRange(entries, { from: '2026-03-02', to: '2026-03-03' }).length, 4);
});

test('lines the hours up', () => {
  const [day, ...rest] = renderReport(buildReport(entries.slice(1, 2))).split('\n');
  assert.match(day, /^Mon,? 2 Mar +0h 45m$/u);
  assert.equal(day.length, 48);
  assert.deepEqual(rest, [
    '  Harbor Books / Stock sync               0h 45m',
    '',
    'Total                                     0h 45m',
    '',
  ]);
});

test('says so when nothing is left', () => {
  assert.equal(renderReport(buildReport([])), 'No entries.\n');
});
