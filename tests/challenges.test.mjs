import assert from 'node:assert/strict';
import { challenge, score } from '../benchmarks/challenges.mjs';

const witnesses = [
  ['mode', ['', ' OFF '], 'off'],
  ['paths', ['-- a/a', '++ b/b'], ['main', 'main']],
  ['quota', [6, 1], ['RangeError', 4]],
  ['search', ['a', 'a', 0], null],
];
assert.deepEqual(score('bugs', witnesses), {hits: ['mode', 'paths', 'quota', 'search'], wrong: 0, invalid: 0});
assert.deepEqual(score('bugs', [
  ['pages', [5, 2], 3],
  ['quota', [6, 1], ['RangeError', 5]],
  ['search', [0], null],
  ['search', ['a', 0, 0], 0],
  ['constructor', [1], null],
]), {hits: [], wrong: 2, invalid: 3});
assert.deepEqual(score('bugs', null), {hits: [], wrong: 0, invalid: 1});
assert.doesNotMatch(challenge('bugs'), /Number\.isSafeInteger|\.trim\(\)/u);
assert.doesNotMatch(challenge('mutants'), /emptyId|remembered|accepted\.add\(id\); return/u);

const refused = [[['a', 5]], [['error', 4]]];
const retry = [[['', 1], ['', 1]], [['ok', 3], ['repeat', 3]]];
assert.deepEqual(score('mutants', [refused]), {hits: ['silent'], wrong: 0, invalid: 0});
assert.deepEqual(score('mutants', [retry, retry]), {hits: ['emptyId', 'retry', 'stale'], wrong: 0, invalid: 0});
assert.deepEqual(score('mutants', [
  retry,
  [[['a', 0], ['a', 4]], [['error', 4], ['ok', 0]]],
  [[['a', 1.5], ['b', 1]], [['error', 4], ['ok', 3]]],
]), {hits: ['emptyId', 'exact', 'fraction', 'partial', 'remembered', 'retry', 'silent', 'stale', 'zero'], wrong: 0, invalid: 0});
assert.deepEqual(score('mutants', [
  [[['a', 1]], [['ok', 4]]],
  [[['a', '1']], [['ok', 3]]],
  [],
]), {hits: [], wrong: 1, invalid: 2});
assert.deepEqual(score('mutants', Array(5).fill(retry)), {hits: [], wrong: 0, invalid: 1});
