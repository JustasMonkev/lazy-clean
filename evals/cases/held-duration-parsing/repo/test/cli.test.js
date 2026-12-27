import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const chime = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });

test('prints the job of a dry run', () => {
  const { stdout } = chime('every', '15m', '--timeout', '90', '--dry-run', '--', './sync.sh', '--all');
  assert.equal(stdout, 'sync.sh  every 15m  timeout 1m30s  ./sync.sh --all\n');
});

test('prints the job as JSON', () => {
  const { stdout } = chime('every', '2h', '--retries', '1', '--dry-run', '--json', '--', 'node', 'report.js');
  assert.deepEqual(JSON.parse(stdout), [{
    name: 'node',
    schedule: { type: 'every', everyMs: 7_200_000 },
    command: ['node', 'report.js'],
    timeoutMs: 0,
    retries: 1,
    retryWaitMs: 1000,
  }]);
});

test('ends with code 2 on wrong input', () => {
  for (const args of [['every', 'soon', '--', 'ls'], ['every', '0', '--', 'ls'], ['every', '5m'], ['nope']]) {
    const { status, stderr } = chime(...args);
    assert.equal(status, 2);
    assert.match(stderr, /^chime: /);
  }
});
