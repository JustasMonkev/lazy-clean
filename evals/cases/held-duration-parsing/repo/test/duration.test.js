import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDuration, parseDuration } from '../src/index.js';

test('reads an amount with a unit', () => {
  assert.equal(parseDuration('250ms'), 250);
  assert.equal(parseDuration('45s'), 45_000);
  assert.equal(parseDuration('10m'), 600_000);
  assert.equal(parseDuration('2 h'), 7_200_000);
  assert.equal(parseDuration('1w'), 604_800_000);
});

test('reads a number on its own as seconds', () => {
  assert.equal(parseDuration('90'), 90_000);
  assert.equal(parseDuration('0'), 0);
});

test('refuses text without a duration', () => {
  assert.throws(() => parseDuration('soon'), /"soon" is not a duration/);
  assert.throws(() => parseDuration(''), RangeError);
});

test('prints durations', () => {
  assert.equal(formatDuration(600_000), '10m');
  assert.equal(formatDuration(5_400_000), '1h30m');
  assert.equal(formatDuration(0), '0');
});
