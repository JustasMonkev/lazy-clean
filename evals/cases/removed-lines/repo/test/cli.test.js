import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../bin/tally.js', import.meta.url));
const tally = (...args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });

test('prints one row per invoice', () => {
  const { stdout, status } = tally('2025-03', '--format', 'table');
  assert.equal(status, 0);
  assert.equal(stdout.trimEnd().split('\n').length, 3);
  assert.match(stdout, /^2025-03-acme\s+Acme, Ltd\s+902\.50 EUR$/mu);
});

test('refuses a missing month', () => {
  const { stderr, status } = tally();
  assert.equal(status, 2);
  assert.match(stderr, /^usage: tally/u);
});

test('names an unknown format', () => {
  const { stderr, status } = tally('2025-03', '--format', 'pdf');
  assert.equal(status, 1);
  assert.match(stderr, /unknown format: pdf/u);
});
