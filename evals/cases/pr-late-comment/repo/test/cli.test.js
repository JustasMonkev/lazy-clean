import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { run } from '../src/cli.js';

let folder;
let file;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'catalog-'));
  file = join(folder, 'products.json');
  writeFileSync(file, JSON.stringify([
    { sku: 'AX-100', name: 'Hex bolt M8', priceCents: 35, stock: 420 },
    { sku: 'BR-020', name: 'Steel bracket', priceCents: 475, stock: 36 },
  ]));
});

afterEach(() => rmSync(folder, { recursive: true }));

function catalog(...args) {
  const output = [];
  const code = run(args, file, { out: text => output.push(text), err: text => output.push(text) });
  return { code, output: output.join('\n') };
}

test('search matches every word', () => {
  assert.match(catalog('search', 'bolt', 'hex').output, /^AX-100 /);
  assert.equal(catalog('search', 'bolt', 'steel').output, 'No products');
});

test('price is saved to the file', () => {
  assert.equal(catalog('price', 'BR-020', '5.10').output, 'BR-020 is now 5.10');
  assert.equal(JSON.parse(readFileSync(file, 'utf8'))[1].priceCents, 510);
});

test('mistakes are reported without a stack trace', () => {
  assert.deepEqual(catalog('price', 'ZZ-1', '1.00'), { code: 1, output: 'No product ZZ-1' });
  assert.equal(catalog('price', 'BR-020', 'five').code, 1);
  assert.equal(catalog('sell').code, 2);
});
