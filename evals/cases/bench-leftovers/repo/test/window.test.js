import assert from 'node:assert/strict';
import { test } from 'node:test';
import { peakLoad } from '../src/window.js';

const every = (step, loads) => loads.map((load, index) => ({ at: index * step, load }));

test('takes the highest load in the window ending at each sample', () => {
  assert.deepEqual(peakLoad(every(10, [1, 4, 2, 3, 1, 1]), 30), [1, 4, 4, 4, 3, 3]);
});

test('leaves out a sample that is exactly one window old', () => {
  assert.deepEqual(peakLoad(every(10, [5, 1, 1]), 20), [5, 5, 1]);
});

test('skips gaps and gives null when there is nothing else', () => {
  assert.deepEqual(peakLoad(every(10, [null, 2, null, null, null]), 20), [null, 2, 2, null, null]);
});

test('handles uneven times', () => {
  const samples = [{ at: 0, load: 3 }, { at: 1, load: 2 }, { at: 50, load: 1 }, { at: 51, load: 4 }];
  assert.deepEqual(peakLoad(samples, 50), [3, 3, 2, 4]);
});

test('has no peaks without samples', () => {
  assert.deepEqual(peakLoad([], 10), []);
});
