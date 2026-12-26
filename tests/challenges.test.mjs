import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { challenge, score } from '../benchmarks/challenges.mjs';
import { compare } from '../benchmarks/compare-challenges.mjs';
import { main as runBenchmarks } from '../benchmarks/run.mjs';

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

{
  let inFlight = 0;
  let peakInFlight = 0;
  const waiters = [];
  const stubRun = async () => {
    inFlight += 1;
    if (inFlight > peakInFlight) peakInFlight = inFlight;
    if (inFlight === 6) {
      while (waiters.length) waiters.shift()();
    } else {
      await new Promise((resolve) => waiters.push(resolve));
    }
    inFlight -= 1;
    return {
      status: 0,
      error: null,
      ms: 1,
      stdout: JSON.stringify({
        result: JSON.stringify(witnesses),
        usage: { input_tokens: 10, output_tokens: 5 },
        total_cost_usd: 0,
        modelUsage: { 'stub-model': {} },
      }),
      stderr: '',
    };
  };
  const concurrent = await compare(['HEAD', 'stub-model', 'bugs', '--concurrency=6'], { run: stubRun });
  try {
    assert.equal(peakInFlight, 6);
    assert.equal(concurrent.results.length, 6);
    assert.deepEqual(
      concurrent.results.map(({ trial, arm }) => [trial, arm]),
      [[1, 'base'], [1, 'candidate'], [2, 'candidate'], [2, 'base'], [3, 'base'], [3, 'candidate']],
    );
    const saved = JSON.parse(readFileSync(join(concurrent.output, 'results.json'), 'utf8'));
    assert.equal(saved.results.length, 6);
  } finally {
    rmSync(concurrent.output, { recursive: true, force: true });
  }
  await assert.rejects(compare(['HEAD', 'stub-model', 'bugs', '--concurrency=0'], { run: stubRun }), /--concurrency/u);
  await assert.rejects(compare(['HEAD', 'stub-model', 'bugs', '--concurrency=13'], { run: stubRun }), /--concurrency/u);
}

{
  const scratch = mkdtempSync(join(tmpdir(), 'lazy-run-concurrency-'));
  try {
    const barrierDir = join(scratch, 'barrier');
    const configPath = join(scratch, 'config.json');
    const out = join(scratch, 'out');
    const barrierScript = `
      const fs = require('node:fs');
      const path = require('node:path');
      const dir = ${JSON.stringify(barrierDir)};
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, String(process.pid)), 'ready');
      const timer = setInterval(() => {
        if (fs.readdirSync(dir).length >= 6) {
          clearInterval(timer);
          process.exit(0);
        }
      }, 10);
    `;
    writeFileSync(configPath, JSON.stringify({
      command: [process.execPath, '-e', barrierScript],
      model: 'fake-concurrent',
      trials: 3,
      concurrency: 6,
      timeoutMs: 5000,
    }));
    assert.equal(await runBenchmarks([configPath, out, 'explicit-values']), 0);
    const report = JSON.parse(readFileSync(join(out, 'results.json'), 'utf8'));
    assert.equal(report.config.concurrency, 6);
    assert.deepEqual(
      report.results.map(({ trial, arm }) => [trial, arm]),
      [[1, 'off'], [1, 'on'], [2, 'on'], [2, 'off'], [3, 'off'], [3, 'on']],
    );
    assert.equal(report.results.every((row) => row.status === 0 && row.error === null), true);

    const badConfig = join(scratch, 'bad.json');
    writeFileSync(badConfig, JSON.stringify({ command: [process.execPath, '-e', ''], model: 'fake', trials: 1, concurrency: 0 }));
    await assert.rejects(runBenchmarks([badConfig, join(scratch, 'bad-out'), 'explicit-values']), /concurrency/u);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
