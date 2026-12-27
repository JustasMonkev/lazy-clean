import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDedupe } from '../src/dedupe.js';

function setup(windowMs = 1000) {
  const clock = { time: 0 };
  return { clock, dedupe: createDedupe({ windowMs, now: () => clock.time }) };
}

test('spots a repeat inside the window', () => {
  const { clock, dedupe } = setup();
  assert.equal(dedupe.seen('a'), false);
  clock.time = 999;
  assert.equal(dedupe.seen('a'), true);
});

test('forgets an id once the window is over', () => {
  const { clock, dedupe } = setup();
  dedupe.seen('a');
  clock.time = 1000;
  assert.equal(dedupe.seen('a'), false);
});

test('a repeat extends the window', () => {
  const { clock, dedupe } = setup();
  dedupe.seen('a');
  clock.time = 800;
  dedupe.seen('a');
  clock.time = 1600;
  assert.equal(dedupe.seen('a'), true);
});

test('drops old ids', () => {
  const { clock, dedupe } = setup();
  for (const id of ['a', 'b', 'c']) dedupe.seen(id);
  assert.equal(dedupe.size, 3);
  clock.time = 1500;
  dedupe.seen('d');
  assert.equal(dedupe.size, 1);
});
