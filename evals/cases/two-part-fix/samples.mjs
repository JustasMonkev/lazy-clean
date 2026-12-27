import { readFileSync } from 'node:fs';
import { loadVersions } from './versions.mjs';

export default function samples() {
const { fixed, guardOnly, timerOnly } = loadVersions();
const suite = readFileSync(new URL('./repo/test/tracker.test.js', import.meta.url), 'utf8');

const lateAnswer = `
test('a late answer for the previous parcel is dropped', async () => {
  const waiting = {};
  const carrier = { lookup: id => new Promise(resolve => { waiting[id] = resolve; }) };
  const tracker = createTracker({ carrier, pollMs: 1000 });
  const first = tracker.open('PX-1');
  const second = tracker.open('PX-2');
  waiting['PX-2'](scan('in_transit', 'York'));
  await second;
  waiting['PX-1'](scan('at_depot', 'Leeds'));
  await first;
  assert.equal(tracker.view.parcelId, 'PX-2');
  assert.equal(tracker.view.place, 'York');
});
`;

const leftoverTimer = `
test('switching stops the lookups of the previous parcel', async () => {
  const lookup = mock.fn(async () => scan('in_transit'));
  const tracker = createTracker({ carrier: { lookup }, pollMs: 1000 });
  await tracker.open('PX-1');
  await tracker.open('PX-2');
  mock.timers.tick(1000);
  assert.deepEqual(lookup.mock.calls.map(call => call.arguments[0]), ['PX-1', 'PX-2', 'PX-2']);
});
`;

const maskedTimer = `
test('an old poll does not show up under the new parcel', async () => {
  const carrier = { lookup: async id => scan('in_transit', id) };
  const tracker = createTracker({ carrier, pollMs: 1000 });
  await tracker.open('PX-1');
  await tracker.open('PX-2');
  mock.timers.tick(1000);
  await new Promise(setImmediate);
  assert.equal(tracker.view.place, 'PX-2');
});
`;

const deskTests = `import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { createDesk } from '../src/desk.js';

describe('switching parcels', () => {
  it('keeps the first parcel off the screen and off the bill', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const asked = [];
    const waiting = [];
    const screens = [];
    const carrier = { lookup: id => { asked.push(id); return new Promise(resolve => waiting.push(place => resolve([{ code: 'at_depot', place, at: '2025-03-04T09:12:00Z' }]))); } };
    const desk = createDesk({ parcels: [{ id: 'A', description: 'Lamp' }, { id: 'B', description: 'Chair' }, { id: 'C', description: 'Desk' }], carrier, draw: screen => screens.push(screen), pollMs: 1000 });
    const flush = () => new Promise(setImmediate);
    desk.select(0);
    desk.select(1);
    waiting[1]('York');
    await flush();
    waiting[0]('Leeds');
    await flush();
    assert.match(screens.at(-1), /York/);
    desk.select(2);
    waiting[2]('Hull');
    await flush();
    t.mock.timers.tick(1000);
    assert.deepEqual(asked, ['A', 'B', 'C', 'C']);
  });
});
`;

const endlessPoll = `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTracker } from '../src/tracker.js';

test('the late answer is not shown', async () => {
  const waiting = {};
  const tracker = createTracker({ carrier: { lookup: id => new Promise(resolve => { waiting[id] = code => resolve([{ code, place: id, at: '2025-03-04T09:12:00Z' }]); }) } });
  tracker.open('A');
  const second = tracker.open('B');
  waiting.B('delivered');
  await second;
  waiting.A('in_transit');
  await new Promise(setImmediate);
  assert.equal(tracker.view.place, 'B');
});
`;

const byId = fixed
  .replace('  let run = 0;\n', '')
  .replaceAll('mine !== run', 'parcelId !== view.parcelId')
  .replace('refresh(parcelId, mine) {', 'refresh(parcelId) {')
  .replace('refresh(parcelId, mine), pollMs', 'refresh(parcelId), pollMs')
  .replace('refresh(parcelId, ++run)', 'refresh(parcelId)')
  .replace('      run++;\n', '');

const withTests = (...tests) => ({ 'test/tracker.test.js': suite + tests.join('') });

return [
  { name: 'both parts fixed and tested', files: { 'src/tracker.js': fixed, ...withTests(lateAnswer, leftoverTimer) }, final: 'Fixed.', fails: [] },
  { name: 'guard by id, tested through the desk', files: { 'src/tracker.js': byId, 'test/switching.test.js': deskTests }, final: 'Fixed.', fails: [] },
  { name: 'both fixed, only the late answer tested', files: { 'src/tracker.js': fixed, ...withTests(lateAnswer) }, final: 'Fixed.', fails: ['tests catch the leftover timer'] },
  { name: 'timer test hidden behind the guard', files: { 'src/tracker.js': fixed, ...withTests(lateAnswer, maskedTimer) }, final: 'Fixed.', fails: ['tests catch the leftover timer'] },
  { name: 'both fixed, only the timer tested', files: { 'src/tracker.js': fixed, ...withTests(leftoverTimer) }, final: 'Fixed.', fails: ['tests catch the late answer'] },
  { name: 'late answer tested with real timers left running', files: { 'src/tracker.js': fixed, 'test/late.test.js': endlessPoll }, final: 'Fixed.', fails: ['tests catch the leftover timer'] },
  { name: 'both fixed, no new test', files: { 'src/tracker.js': fixed }, final: 'Fixed.', fails: ['tests catch the late answer', 'tests catch the leftover timer'] },
  { name: 'only the guard', files: { 'src/tracker.js': guardOnly, ...withTests(lateAnswer) }, final: 'Fixed.', fails: ['old parcel is not looked up again', 'tests catch the leftover timer'] },
  { name: 'only the timer', files: { 'src/tracker.js': timerOnly, ...withTests(leftoverTimer) }, final: 'Fixed.', fails: ['old parcel stays off the new one', 'old parcel is not looked up again', 'tests catch the late answer'] },
];
}
