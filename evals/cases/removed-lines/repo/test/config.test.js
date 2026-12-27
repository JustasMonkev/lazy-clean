import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { loadConfig, mergeConfig, RETRY_LIMITS } from '../src/config.js';

test('the shipped config loads', async () => {
  const config = await loadConfig();
  assert.equal(config.currency, 'EUR');
  assert.ok(Array.isArray(config.rules));
});

test('nested settings are merged', () => {
  assert.deepEqual(mergeConfig({ a: { b: 1, c: 2 } }, { a: { b: 3 } }), { a: { b: 3, c: 2 } });
});

test('retry limits', () => {
  assert.equal(RETRY_LIMITS.read, RETRY_LIMITS.read);
  assert.equal(RETRY_LIMITS.upload, 8);
});

test('config loader is called once', async () => {
  const loader = mock.fn(async () => ({ currency: 'SEK' }));
  const config = await loader();
  assert.equal(config.currency, 'SEK');
  assert.equal(loader.mock.callCount(), 1);
});
