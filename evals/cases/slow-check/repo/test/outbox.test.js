import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaults } from '../src/config.js';
import { createOutbox } from '../src/outbox.js';

function setup(config = {}) {
  const clock = { time: 0 };
  return { clock, outbox: createOutbox({ config: { ...defaults, ...config }, now: () => clock.time }) };
}

test('hands out each event once until it is settled', () => {
  const { outbox } = setup();
  outbox.add({ id: 'a' });
  assert.deepEqual(outbox.claim(10), [{ id: 'a' }]);
  assert.deepEqual(outbox.claim(10), []);
  outbox.done('a');
  assert.equal(outbox.pending, 0);
});

test('waits longer after every failure', () => {
  const { clock, outbox } = setup({ retryBaseMs: 100 });
  outbox.add({ id: 'a' });
  outbox.claim(1);
  outbox.retry('a', 'offline');
  clock.time = 99;
  assert.equal(outbox.claim(1).length, 0);
  clock.time = 100;
  assert.equal(outbox.claim(1).length, 1);
  outbox.retry('a', 'offline');
  clock.time = 299;
  assert.equal(outbox.claim(1).length, 0);
  clock.time = 300;
  assert.equal(outbox.claim(1).length, 1);
});

test('parks an event after the last attempt', () => {
  const { outbox } = setup({ maxAttempts: 1 });
  outbox.add({ id: 'a' });
  outbox.claim(1);
  outbox.retry('a', 'gone');
  assert.equal(outbox.pending, 0);
  assert.deepEqual(outbox.parked, [{ event: { id: 'a' }, reason: 'gone' }]);
});

test('claims no more than the limit', () => {
  const { outbox } = setup();
  for (const id of ['a', 'b', 'c']) outbox.add({ id });
  assert.equal(outbox.claim(2).length, 2);
  assert.equal(outbox.claim(2).length, 1);
});
