import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createScheduler } from '../src/index.js';

function fakeClock(start = 0) {
  let now = start;
  return { now: () => now, sleep: async ms => { now += ms; } };
}

const job = { name: 'sync', schedule: { type: 'every', everyMs: 60_000 }, command: ['sync'], timeoutMs: 5000, retries: 0, retryWaitMs: 1000 };

test('runs a job at every interval', async () => {
  const stop = new AbortController();
  const starts = [];
  await createScheduler([job], {
    clock: fakeClock(),
    run: async (command, { timeoutMs }) => ({ ok: timeoutMs === 5000, reason: '' }),
    onFinish: entry => { if (starts.push(entry.startedAt) === 3) stop.abort(); },
  }).start(stop.signal);
  assert.deepEqual(starts, [60_000, 120_000, 180_000]);
});

test('tries again after a failure', async () => {
  const stop = new AbortController();
  const results = [{ ok: false, reason: 'exit code 1' }, { ok: true, reason: '' }];
  const finished = [];
  await createScheduler([{ ...job, retries: 2 }], {
    clock: fakeClock(),
    run: async () => results.shift(),
    onFinish: entry => { finished.push(entry); stop.abort(); },
  }).start(stop.signal);
  assert.deepEqual(finished, [{ job: 'sync', startedAt: 60_000, tookMs: 1000, ok: true, reason: '' }]);
});
