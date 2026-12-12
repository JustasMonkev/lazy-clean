import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateCases, selectCases } from '../skills/layz-test/scripts/generate.mjs';
import { generateRows } from '../benchmarks/generated-cases.mjs';
import { deterministic } from '../benchmarks/results/replication-20261212/cases.mjs';
import { scoreProjects } from '../benchmarks/historical.mjs';

const options = {depth: 2, limit: 6};
const actions = prefix => prefix[0] === false ? [] : [false, 0, ''];
const expected = [[false], [0], [''], [0, false], [0, 0], [0, '']];
assert.deepEqual([...generateCases(actions, options)], expected);
assert.deepEqual([...generateCases(actions, {depth: 1, limit: 10})], expected.slice(0, 3));
assert.deepEqual([...generateCases(actions, {depth: 0, limit: 1})], []);
assert.deepEqual([...generateCases(actions, {depth: 2, limit: 0})], []);
assert.throws(() => [...generateCases(actions, {depth: 2, limit: Infinity})], RangeError);
assert.throws(() => [...generateCases(actions, {depth: -1, limit: 3})], RangeError);
function* unbounded() {
  yield 'a';
  yield 'b';
  throw new Error('read past budget');
}
assert.deepEqual([...generateCases(unbounded, {depth: 2, limit: 2})], [['a'], ['b']]);
const candidates = [[1], [1, 1, 1], [1, 2], [2, 3], [4, 3]];
assert.deepEqual(selectCases(candidates, values => values, 2), [[1, 2], [4, 3]]);
assert.deepEqual(selectCases(candidates, values => values, 0), []);
assert.deepEqual(selectCases([[0], [0]], values => values, 3), [[0]]);
assert.deepEqual(selectCases(generateCases(actions, options), values => values, 2), [[0, false], ['']]);
const overBudget = Array(6).fill(['pages', [5, 2], 0]);
assert.deepEqual(generateRows('bugs', overBudget), generateRows('bugs'));
assert.deepEqual(generateRows('mutants', [[[['a', 1]], [['ok', 0]]]]), generateRows('mutants'));

const logs = new URL('../benchmarks/results/generation-20261212.json', import.meta.url);
const script = new URL('../benchmarks/replay-generated.mjs', import.meta.url);
const run = () => execFileSync(process.execPath, [fileURLToPath(script), fileURLToPath(logs)], {encoding: 'utf8', timeout: 10000});
const output = run();
assert.equal(run(), output);
const {generated, trials} = JSON.parse(output);
assert.deepEqual(generated.bugs.hits, ['mode', 'quota', 'search']);
assert.equal(generated.bugs.wrong + generated.bugs.invalid, 0);
assert.equal(generated.mutants.hits.length, 9);
assert.equal(generated.mutants.rows.length, 4);
assert.equal(generated.mutants.wrong + generated.mutants.invalid, 0);
assert.equal(trials.length, 12);
for (const {kind, arm, trial, modelOnly, combined} of trials) {
  assert.equal(combined.wrong + combined.invalid, 0);
  assert(combined.rows.length <= (kind === 'bugs' ? 5 : 4));
  for (const hit of modelOnly.hits) assert(combined.hits.includes(hit), arm + ' ' + trial + ' lost ' + hit);
  if (kind === 'bugs') assert.deepEqual(combined.hits, ['mode', 'paths', 'quota', 'search']);
  else assert(combined.hits.includes('emptyId'));
}

const saved = folder => JSON.parse(readFileSync(new URL('../benchmarks/results/' + folder + '/observations.json', import.meta.url), 'utf8'));
const original = saved('real-20261212');
assert.deepEqual(scoreProjects(original.hits), original.scores);
const observations = saved('replication-20261212');
assert.deepEqual(deterministic(), observations.generated);
assert.equal(Object.keys(observations.ranks).length, 19);
for (const [name, ranks] of Object.entries(observations.ranks)) {
  assert.match(ranks, /^[0-3]{8}$/);
  const rows = [...ranks].map((rank, index) => [Number(rank), Number(observations.ranks.generated[index])]);
  const score = observations.scores[name];
  assert.equal(score.first, rows.filter(([r]) => r === 1).length);
  assert.equal(score.three, rows.filter(([r]) => r > 0).length);
  if (name === 'generated') continue;
  assert.equal(score.twoPlusOne, rows.filter(([r, g]) => r === 1 || r === 2 || g === 1).length);
  assert.equal(score.threePlusThree, rows.filter(([r, g]) => r || g).length);
}
