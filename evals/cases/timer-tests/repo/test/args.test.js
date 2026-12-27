import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readArgs } from '../src/args.js';

test('the file name follows the month unless --out is given', () => {
  assert.deepEqual(readArgs(['2025-03']), { month: '2025-03', out: 'ledger-2025-03.csv', quiet: false });
  assert.equal(readArgs(['2025-03', '--out', 'march.csv']).out, 'march.csv');
});

test('a missing or impossible month is refused', () => {
  for (const argv of [[], ['2025-13'], ['march'], ['2025-03', '2025-04']]) assert.throws(() => readArgs(argv), /usage/);
});
