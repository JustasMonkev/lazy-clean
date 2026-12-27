import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'loadwatch-'));
after(() => rmSync(folder, { recursive: true }));

const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });

test('prints totals and busy spans', () => {
  const file = join(folder, 'day.csv');
  writeFileSync(file, 'time,load\n2025-03-01T00:00:00Z,1\n2025-03-01T00:00:30Z,4\n2025-03-01T00:01:00Z,1\n');
  assert.equal(run(file, '--window', '1m', '--limit', '3').stdout,
    '3 samples, 0 gaps, average 2.00\n2025-03-01 00:00:30  busy for 30s, peak 4.00\n');
});

test('explains a bad duration', () => {
  const file = join(folder, 'empty.csv');
  writeFileSync(file, 'time,load\n');
  const result = run(file, '--window', 'soon');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /bad duration "soon"/);
});
