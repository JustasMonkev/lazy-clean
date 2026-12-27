import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { run } from '../src/index.js';

function start(...argv) {
  const result = { output: '', errors: '' };
  result.code = run(argv, {
    readFile: file => readFileSync(new URL(`../samples/${file}`, import.meta.url), 'utf8'),
    write: text => { result.output += text; },
    writeError: text => { result.errors += text; },
  });
  return result;
}

test('prints a report', () => {
  const { code, output } = start('sales', 'sales.csv', '--limit', '1');
  assert.equal(code, 0);
  assert.match(output, /PUMP-A/);
  assert.match(output, /2 more not shown\nTotal: \$1,334\.50/);
});

test('prints csv', () => {
  const { output } = start('refunds', 'refunds.csv', '--csv');
  assert.equal(output, 'Product,Refunds,Items,Total,Average,Depots\nPUMP-A,1,1,-124000,-124000,north\nHOSE-20,1,1,-1850,-1850,north\n');
});

test('explains wrong options', () => {
  assert.deepEqual(start('sales', 'sales.csv', '--day'), { output: '', errors: 'unknown option --day\n', code: 2 });
  assert.equal(start('stock', 'sales.csv').code, 2);
});
