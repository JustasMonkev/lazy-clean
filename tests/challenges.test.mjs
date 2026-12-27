import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  let calls = 0;
  let outputDir = null;
  let activeSettled = false;
  let releaseSecond;
  const secondStarted = new Promise((resolve) => { releaseSecond = resolve; });
  let finishSecond;
  const secondGate = new Promise((resolve) => { finishSecond = resolve; });
  const failingRun = async (_command, cwd) => {
    outputDir ??= cwd;
    const id = ++calls;
    if (id === 1) {
      await secondStarted;
      throw new Error('boom');
    }
    if (id === 2) {
      releaseSecond();
      await secondGate;
      activeSettled = true;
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
    }
    throw new Error(`unexpected job ${id}`);
  };
  let rejected = false;
  const pending = compare(['HEAD', 'stub-model', 'bugs', '--concurrency=2'], { run: failingRun })
    .catch((error) => {
      rejected = true;
      throw error;
    });
  try {
    await secondStarted;
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(rejected, false);
    assert.equal(activeSettled, false);
    finishSecond();
    await assert.rejects(pending, /boom/u);
    assert.equal(activeSettled, true);
    assert.equal(calls, 2);
    const saved = JSON.parse(readFileSync(join(outputDir, 'results.json'), 'utf8'));
    assert.equal(saved.results.length, 1);
  } finally {
    if (outputDir) rmSync(outputDir, { recursive: true, force: true });
  }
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

{
  const scratch = mkdtempSync(join(tmpdir(), 'lazy-run-worker-failure-'));
  try {
    const readyFile = join(scratch, 'worker2-ready');
    const configPath = join(scratch, 'config.json');
    const out = join(scratch, 'out');
    const initialSigint = process.listenerCount('SIGINT');
    const initialSigterm = process.listenerCount('SIGTERM');
    const script = `
      const fs = require('node:fs');
      const path = require('node:path');
      const readyFile = ${JSON.stringify(readyFile)};
      const job = path.basename(path.dirname(process.cwd()));
      if (job === 'explicit-values-1-off') {
        const timer = setInterval(() => {
          if (!fs.existsSync(readyFile)) return;
          clearInterval(timer);
          fs.mkdirSync('extra', { recursive: true });
          for (let i = 0; i < 1001; i++) fs.writeFileSync(path.join('extra', String(i)), '');
          process.exit(0);
        }, 10);
      } else {
        const tmp = readyFile + '.tmp';
        fs.writeFileSync(tmp, String(process.pid));
        fs.renameSync(tmp, readyFile);
        setTimeout(() => process.exit(0), 20000);
      }
    `;
    writeFileSync(configPath, JSON.stringify({
      command: [process.execPath, '-e', script],
      model: 'fake-concurrent-failure',
      trials: 3,
      concurrency: 2,
      timeoutMs: 15000,
    }));
    const started = Date.now();
    await assert.rejects(runBenchmarks([configPath, out, 'explicit-values']), /workspace file limit/u);
    assert.ok(Date.now() - started < 10000);
    const worker2Pid = Number(readFileSync(readyFile, 'utf8'));
    assert.throws(() => process.kill(worker2Pid, 0), { code: 'ESRCH' });
    assert.equal(process.listenerCount('SIGINT'), initialSigint);
    assert.equal(process.listenerCount('SIGTERM'), initialSigterm);
    const report = JSON.parse(readFileSync(join(out, 'results.json'), 'utf8'));
    assert.deepEqual(report.results, []);
    assert.equal(existsSync(join(out, 'explicit-values-1-on', 'grade.txt')), false);
    assert.equal(existsSync(join(out, 'explicit-values-2-on')), false);
    assert.equal(existsSync(join(out, 'explicit-values-2-off')), false);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  const scratch = mkdtempSync(join(tmpdir(), `lazy-run-concurrent-${signal.toLowerCase()}-`));
  try {
    const readyDir = join(scratch, 'ready');
    const configPath = join(scratch, 'config.json');
    const out = join(scratch, 'out');
    const initialListeners = process.listenerCount(signal);
    const script = `
      const fs = require('node:fs');
      const path = require('node:path');
      const dir = ${JSON.stringify(readyDir)};
      fs.mkdirSync(dir, { recursive: true });
      const tmp = path.join(dir, '.' + process.pid);
      fs.writeFileSync(tmp, String(process.pid));
      fs.renameSync(tmp, path.join(dir, path.basename(path.dirname(process.cwd()))));
      setTimeout(() => process.exit(0), 20000);
    `;
    writeFileSync(configPath, JSON.stringify({
      command: [process.execPath, '-e', script],
      model: 'fake-concurrent-interrupt',
      trials: 3,
      concurrency: 2,
      timeoutMs: 10000,
    }));
    const notify = setInterval(() => {
      if (existsSync(readyDir) && readdirSync(readyDir).filter((name) => !name.startsWith('.')).length >= 2) {
        clearInterval(notify);
        process.emit(signal);
      }
    }, 10);
    let code;
    try {
      code = await runBenchmarks([configPath, out, 'explicit-values']);
    } finally {
      clearInterval(notify);
    }
    assert.equal(code, 130);
    assert.equal(process.listenerCount(signal), initialListeners);
    const readyNames = readdirSync(readyDir).filter((name) => !name.startsWith('.'));
    assert.equal(readyNames.length, 2);
    for (const name of readyNames) {
      const pid = Number(readFileSync(join(readyDir, name), 'utf8'));
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    }
    const report = JSON.parse(readFileSync(join(out, 'results.json'), 'utf8'));
    assert.deepEqual(
      report.results.map(({ trial, arm, error, gradeError, pass, sourceBytesAfter }) => ({
        trial, arm, error, gradeError, pass, sourceBytesAfter,
      })),
      [
        { trial: 1, arm: 'off', error: 'interrupted', gradeError: 'interrupted', pass: false, sourceBytesAfter: null },
        { trial: 1, arm: 'on', error: 'interrupted', gradeError: 'interrupted', pass: false, sourceBytesAfter: null },
      ],
    );
    assert.equal(existsSync(join(out, 'explicit-values-2-on')), false);
    assert.equal(existsSync(join(out, 'explicit-values-2-off')), false);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
