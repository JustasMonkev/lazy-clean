import assert from 'node:assert/strict';
import { test } from 'node:test';
import { busySpans, summarise } from '../src/index.js';

const samples = [1, 5, 1, 1, 1, null, 6, 7, 1].map((load, index) => ({ at: index * 1000, load }));

test('joins samples that stay over the limit into one span', () => {
  assert.deepEqual(busySpans(samples, { windowMs: 2000, limit: 5 }), [
    { from: 1000, to: 2000, peak: 5 },
    { from: 6000, to: 8000, peak: 7 },
  ]);
});

test('counts samples, gaps and busy time', () => {
  const report = summarise(samples, { windowMs: 2000, limit: 5 });
  assert.equal(report.samples, 9);
  assert.equal(report.gaps, 1);
  assert.equal(report.average, 23 / 8);
  assert.equal(report.busyMs, 3000);
});

test('has no average without loads', () => {
  assert.equal(summarise([{ at: 0, load: null }], { windowMs: 1000, limit: 1 }).average, null);
});
