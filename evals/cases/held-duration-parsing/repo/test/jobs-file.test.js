import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseJobs } from '../src/index.js';

const parse = (...jobs) => parseJobs(JSON.stringify({ jobs: jobs.map(job => ({ name: 'sync', schedule: 'every 15m', command: ['./sync.sh'], ...job })) }));

test('fills in the defaults', () => {
  assert.deepEqual(parse({}), [{
    name: 'sync',
    schedule: { type: 'every', everyMs: 900_000 },
    command: ['./sync.sh'],
    timeoutMs: 0,
    retries: 0,
    retryWaitMs: 1000,
  }]);
});

test('reads durations and numbers of seconds', () => {
  const [job] = parse({ timeout: '10m', retryWait: 0.5, retries: 2 });
  assert.equal(job.timeoutMs, 600_000);
  assert.equal(job.retryWaitMs, 500);
});

test('reads daily schedules', () => {
  assert.deepEqual(parse({ schedule: 'daily 02:30' })[0].schedule, { type: 'daily', hour: 2, minute: 30 });
});

test('names the job and the key in errors', () => {
  assert.throws(() => parse({ timeout: 'soon' }), /^JobError: sync\.timeout: /);
  assert.throws(() => parse({ timeout: -5 }), /sync\.timeout/);
  assert.throws(() => parse({ schedule: 'every 0s' }), /sync\.schedule/);
  assert.throws(() => parse({ schedule: 'daily 25:00' }), /sync\.schedule/);
  assert.throws(() => parse({}, {}), /sync\.name/);
});
