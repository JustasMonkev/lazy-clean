import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isFinished, summarise } from '../src/summary.js';

test('the newest scan wins whatever order the carrier sends', () => {
  const summary = summarise([
    { code: 'at_depot', place: 'Leeds', at: '2025-03-04T09:12:00Z' },
    { code: 'out_for_delivery', place: 'York', at: '2025-03-05T06:40:00Z' },
    { code: 'picked_up', place: 'Hull', at: '2025-03-03T17:05:00Z' },
  ]);

  assert.deepEqual(summary, { status: 'Out for delivery', place: 'York', updatedAt: '2025-03-05T06:40:00Z' });
});

test('a parcel without scans says so', () => {
  assert.equal(summarise([]).status, 'No scans yet');
});

test('unknown codes are shown as they are', () => {
  assert.equal(summarise([{ code: 'customs_hold', at: '2025-03-04T09:12:00Z' }]).status, 'customs_hold');
});

test('only delivered and returned parcels are finished', () => {
  assert.equal(isFinished('Delivered'), true);
  assert.equal(isFinished('Returned to sender'), true);
  assert.equal(isFinished('Out for delivery'), false);
});
