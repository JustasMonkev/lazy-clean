import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { run } from '../src/cli.js';

const week = fileURLToPath(new URL('./fixtures/week.log', import.meta.url));

function timelog(...args) {
  const out = [];
  const err = [];
  const code = run(args, { out: text => out.push(text), err: text => err.push(text) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('report lists projects by hours', () => {
  assert.deepEqual(timelog('report', week).out.split('\n'), [
    'billing     4.75',
    'website     2.83',
    'intranet    2.50',
    'total       10.08',
  ]);
});

test('report can sort by name', () => {
  const { out } = timelog('report', week, '--sort', 'name');
  assert.deepEqual(out.split('\n').map(line => line.split(' ')[0]), ['billing', 'intranet', 'website', 'total']);
});

test('report prints JSON', () => {
  const { projects, total } = JSON.parse(timelog('report', week, '--json', '--to', '2026-03-02').out);
  assert.deepEqual(projects, [{ project: 'website', minutes: 110 }, { project: 'billing', minutes: 75 }]);
  assert.equal(total, 185);
});

test('the day range includes both ends', () => {
  const { out } = timelog('list', week, '--from', '2026-03-03', '--to', '2026-03-04');
  assert.equal(out.split('\n').length, 2);
});

test('list can be limited to the most recent entries', () => {
  assert.equal(timelog('list', week, '--limit', '1').out, '2026-03-05  14:00-15:00  website  Footer links');
});

test('export writes a file', () => {
  const folder = mkdtempSync(join(tmpdir(), 'timelog-'));
  try {
    const file = join(folder, 'week.csv');
    assert.equal(timelog('export', week, '--out', file).out, `Wrote 6 entries to ${file}`);
    assert.match(readFileSync(file, 'utf8'), /^day,start,end,project,hours,note\n/);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('bad input is a usage error', () => {
  assert.equal(timelog('report', week, '--from', 'monday').err, 'Not a day: monday');
  assert.equal(timelog('report', week, '--sort', 'size').code, 2);
  assert.equal(timelog('report', week, '--colour').code, 2);
  assert.equal(timelog('report', 'missing.log').code, 1);
  assert.match(timelog().err, /^Usage: timelog/);
});
