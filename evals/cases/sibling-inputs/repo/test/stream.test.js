import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createImportStream, scanImports } from '../src/index.js';

function streamed(source, size) {
  const found = [];
  const scanner = createImportStream(item => found.push(item));
  for (let index = 0; index < source.length; index += size) scanner.write(source.slice(index, index + size));
  scanner.end();
  return found;
}

const source = [
  "import a from './a.js';",
  '/* a comment **/',
  "const name = 'it\\'s'; // import './no.js'",
  "const page = `<b>${await import('./b.js')}</b>`;",
  'const quote = /["\'`]/g;',
  "const ratio = width / height; const c = require('./c.cjs');",
  "export { d } from './d.js'",
].join('\n');

test('reports the same imports as scanImports for any chunk size', () => {
  const expected = scanImports(source);
  assert.deepEqual(expected.map(item => item.specifier), ['./a.js', './b.js', './c.cjs', './d.js']);
  for (const size of [1, 2, 3, 7, 64, source.length]) assert.deepEqual(streamed(source, size), expected);
});
