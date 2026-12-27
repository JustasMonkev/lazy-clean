import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSamples } from '../src/parse.js';

test('reads times and loads in time order', () => {
  const text = 'time,load\n2025-03-01T00:00:02Z,0.5\n2025-03-01T00:00:01Z,1.25\n';
  assert.deepEqual(parseSamples(text).map(sample => sample.load), [1.25, 0.5]);
});

test('reads an empty load as a gap', () => {
  assert.equal(parseSamples('time,load\n2025-03-01T00:00:01Z,\n')[0].load, null);
});

test('names the line with a bad value', () => {
  assert.throws(() => parseSamples('time,load\n2025-03-01T00:00:01Z,high\n'), /line 2: bad load "high"/);
  assert.throws(() => parseSamples('time,load\nnoon,1\n'), /line 2: bad time "noon"/);
});

test('wants the header', () => {
  assert.throws(() => parseSamples('2025-03-01T00:00:01Z,1\n'), /expected the header/);
});
