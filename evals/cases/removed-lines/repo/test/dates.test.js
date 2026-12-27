import assert from 'node:assert/strict';
import { test } from 'node:test';
import { daysBetween, isWeekend, monthKey, nextWorkday, parseDay } from '../src/dates.js';

test('days are read as UTC', () => {
  assert.equal(parseDay('2025-03-01').toISOString(), '2025-03-01T00:00:00.000Z');
});

test('month key pads the month', () => {
  assert.equal(monthKey(parseDay('2025-03-31')), '2025-03');
});

test('days between two dates', () => {
  assert.equal(daysBetween(parseDay('2025-02-27'), parseDay('2025-03-02')), 3);
});

test('weekends are skipped', () => {
  assert.equal(isWeekend(parseDay('2025-03-01')), true);
  assert.equal(nextWorkday(parseDay('2025-02-28')).toISOString().slice(0, 10), '2025-03-03');
});
