import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRelay } from '../src/relay.js';
import { sign } from '../src/signature.js';

const secret = 'test-secret';

function setup(options = {}) {
  const sent = [];
  const clock = { time: 0 };
  const relay = createRelay({ secret, now: () => clock.time, send: async event => { sent.push(event.id); }, ...options });
  const accept = event => {
    const body = JSON.stringify(event);
    return relay.accept(body, sign(body, secret));
  };
  return { accept, clock, relay, sent };
}

test('delivers an accepted event', async () => {
  const { accept, relay, sent } = setup();
  assert.deepEqual(accept({ id: 'a' }), { status: 202 });
  await relay.pump();
  assert.deepEqual(sent, ['a']);
  assert.equal(relay.stats().pending, 0);
});

test('delivers a resent event once', async () => {
  const { accept, relay, sent } = setup();
  accept({ id: 'a' });
  assert.deepEqual(accept({ id: 'a' }), { status: 200, repeated: true });
  await relay.pump();
  assert.deepEqual(sent, ['a']);
});

test('refuses a bad signature', () => {
  const { relay } = setup();
  assert.deepEqual(relay.accept('{"id":"a"}', 'sha256=nope'), { status: 401 });
  assert.equal(relay.stats().rejected, 1);
});

test('tries again after a failed send', async () => {
  let failures = 1;
  const { accept, clock, relay } = setup({ retryBaseMs: 10, send: async () => { if (failures-- > 0) throw new Error('503'); } });
  accept({ id: 'a' });
  await relay.pump();
  assert.equal(relay.stats().pending, 1);
  clock.time = 10;
  await relay.pump();
  assert.equal(relay.stats().pending, 0);
  assert.equal(relay.stats().delivered, 1);
});

test('carries on from a snapshot', async () => {
  const first = setup();
  first.accept({ id: 'a' });
  const second = setup({ snapshot: JSON.parse(JSON.stringify(first.relay.snapshot())) });
  assert.equal(second.accept({ id: 'a' }).repeated, true);
  await second.relay.pump();
  assert.deepEqual(second.sent, ['a']);
});
