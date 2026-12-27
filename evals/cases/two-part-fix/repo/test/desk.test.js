import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { createDesk } from '../src/desk.js';

const parcels = [
  { id: 'PX-1', description: 'Desk lamp' },
  { id: 'PX-2', description: 'Office chair' },
];

const carrier = { lookup: async () => [{ code: 'out_for_delivery', place: 'York', at: '2025-03-04T09:12:00Z' }] };

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
});

test('the first screen lists the parcels and asks to pick one', () => {
  const screens = [];
  createDesk({ parcels, carrier, draw: screen => screens.push(screen) }).show();

  assert.deepEqual(screens, ['  1. Desk lamp (PX-1)\n  2. Office chair (PX-2)\n\nPick a parcel to follow']);
});

test('selecting a parcel marks its row and shows its status', async () => {
  const screens = [];
  const desk = createDesk({ parcels, carrier, draw: screen => screens.push(screen) });

  await desk.select(1);

  assert.match(screens[0], /Looking it up/);
  assert.match(screens.at(-1), /^> 2\. Office chair/m);
  assert.match(screens.at(-1), /Out for delivery, York/);
});

test('selecting the same row or a missing row does nothing', async () => {
  const draw = mock.fn();
  const desk = createDesk({ parcels, carrier, draw });

  await desk.select(0);
  const drawn = draw.mock.callCount();
  await desk.select(0);
  await desk.select(9);

  assert.equal(draw.mock.callCount(), drawn);
});
