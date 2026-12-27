import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLog } from '../src/entries.js';
import { toCsv } from '../src/export.js';

test('entries come back in time order', () => {
  const entries = parseLog('2026-03-03 09:00-10:00 b\n2026-03-02 09:00-10:00 a');
  assert.deepEqual(entries.map(entry => entry.project), ['a', 'b']);
});

test('comments and blank lines are skipped', () => {
  assert.deepEqual(parseLog('# note\n\n'), []);
});

test('unreadable lines name the line number', () => {
  assert.throws(() => parseLog('\nyesterday 09:00-10:00 a'), /Line 2/);
  assert.throws(() => parseLog('2026-02-30 09:00-10:00 a'), /Line 1/);
  assert.throws(() => parseLog('2026-03-02 10:00-09:00 a'), /not a valid range/);
});

test('csv quotes notes that need it', () => {
  const csv = toCsv(parseLog('2026-03-02 09:00-10:30 a Say "hi", twice'));
  assert.equal(csv.split('\n')[1], '2026-03-02,09:00,10:30,a,1.50,"Say ""hi"", twice"');
});
