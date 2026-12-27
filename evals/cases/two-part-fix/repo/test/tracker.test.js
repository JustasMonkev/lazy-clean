import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { CarrierError } from '../src/carrier.js';
import { createTracker } from '../src/tracker.js';

const scan = (code, place = 'Leeds') => [{ code, place, at: '2025-03-04T09:12:00Z' }];

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
});

test('opening a parcel shows it as loading and then its latest scan', async () => {
  const phases = [];
  const carrier = { lookup: async () => scan('at_depot') };
  const tracker = createTracker({ carrier, onChange: view => phases.push(view.phase) });

  await tracker.open('PX-1');

  assert.deepEqual(phases, ['loading', 'ready']);
  assert.equal(tracker.view.parcelId, 'PX-1');
  assert.equal(tracker.view.status, 'At depot');
  assert.equal(tracker.view.place, 'Leeds');
});

test('the open parcel is looked up again every pollMs', async () => {
  const lookup = mock.fn(async () => scan('in_transit'));
  const tracker = createTracker({ carrier: { lookup }, pollMs: 1000 });

  await tracker.open('PX-1');
  mock.timers.tick(999);
  assert.equal(lookup.mock.callCount(), 1);
  mock.timers.tick(1);
  assert.equal(lookup.mock.callCount(), 2);
});

test('a delivered parcel is not looked up again', async () => {
  const lookup = mock.fn(async () => scan('delivered'));
  const tracker = createTracker({ carrier: { lookup }, pollMs: 1000 });

  await tracker.open('PX-1');
  mock.timers.tick(5000);

  assert.equal(lookup.mock.callCount(), 1);
});

test('a failed lookup shows a message and is tried again', async () => {
  const lookup = mock.fn(async () => { throw new CarrierError('down', { status: 503 }); });
  const tracker = createTracker({ carrier: { lookup }, pollMs: 1000 });

  await tracker.open('PX-1');
  assert.equal(tracker.view.phase, 'failed');
  assert.equal(tracker.view.problem, 'The carrier is not answering');

  mock.timers.tick(1000);
  assert.equal(lookup.mock.callCount(), 2);
});

test('closing goes back to idle and stops the lookups', async () => {
  const lookup = mock.fn(async () => scan('in_transit'));
  const tracker = createTracker({ carrier: { lookup }, pollMs: 1000 });

  await tracker.open('PX-1');
  tracker.close();
  mock.timers.tick(5000);

  assert.equal(tracker.view.phase, 'idle');
  assert.equal(tracker.view.parcelId, null);
  assert.equal(lookup.mock.callCount(), 1);
});
