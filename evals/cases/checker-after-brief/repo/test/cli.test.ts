import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HELP } from '../src/options.ts';

const timesheet = (...args: string[]) => spawnSync(process.execPath, ['src/cli.ts', ...args], { encoding: 'utf8' });

test('reports a week', () => {
  const { status, stdout } = timesheet('report', 'data/week-10.csv');
  assert.equal(status, 0);
  assert.match(stdout, /Northwind \/ Hosting +2h 15m/u);
  assert.match(stdout, /Total +24h 35m\n$/u);
});

test('limits the dates', () => {
  const { stdout } = timesheet('report', 'data/week-10.csv', '--from', '2026-03-05');
  assert.match(stdout, /Total +3h 35m\n$/u);
});

test('refuses a bad date', () => {
  const { status, stderr } = timesheet('report', 'data/week-10.csv', '--from', 'monday');
  assert.equal(status, 1);
  assert.match(stderr, /--from needs a date/u);
});

test('docs show the same help as the command', () => {
  assert.equal(timesheet('--help').stdout, HELP);
  assert.ok(readFileSync('docs/cli.md', 'utf8').includes(HELP));
});
