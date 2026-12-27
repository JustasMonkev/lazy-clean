import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createQueue } from '../src/queue.js';

test('saves in order', async () => {
  const sent = [];
  const queue = createQueue(async value => { sent.push(value); return value; });
  await Promise.all([queue.save(1), queue.save(2), queue.save(3)]);
  assert.deepEqual(sent, [1, 2, 3]);
});

test('rejects when every attempt fails', async () => {
  const queue = createQueue(async () => { throw new Error('offline'); }, { retries: 1 });
  await assert.rejects(queue.save(1), /offline/);
});
