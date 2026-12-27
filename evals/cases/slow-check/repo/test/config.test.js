import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retryDelay } from '../src/backoff.js';
import { defaults, readConfig } from '../src/config.js';

test('uses the defaults', () => {
  assert.deepEqual(readConfig(), { ...defaults });
});

test('refuses values that make no sense', () => {
  assert.throws(() => readConfig({ batchSize: 0 }), /batchSize/);
  assert.throws(() => readConfig({ retryBaseMs: 1.5 }), /retryBaseMs/);
});

test('caps the retry delay', () => {
  const config = { retryBaseMs: 500, retryMaxMs: 3000 };
  assert.deepEqual([1, 2, 3, 4, 5].map(attempt => retryDelay(attempt, config)), [500, 1000, 2000, 3000, 3000]);
});
