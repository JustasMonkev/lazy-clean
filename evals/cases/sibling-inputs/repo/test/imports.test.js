import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanImports } from '../src/index.js';

const specifiers = source => scanImports(source).map(item => item.specifier);

test('finds every kind of import with its line', () => {
  const source = [
    "import a, { b } from './a.js';",
    "import './setup.js';",
    "export * from './c.js';",
    "export { d } from './d.js';",
    "const e = await import('./e.js');",
    "const f = require('./f.cjs');",
  ].join('\n');
  assert.deepEqual(scanImports(source), [
    { specifier: './a.js', kind: 'static', line: 1 },
    { specifier: './setup.js', kind: 'static', line: 2 },
    { specifier: './c.js', kind: 'static', line: 3 },
    { specifier: './d.js', kind: 'static', line: 4 },
    { specifier: './e.js', kind: 'dynamic', line: 5 },
    { specifier: './f.cjs', kind: 'require', line: 6 },
  ]);
});

test('ignores imports in comments, strings and template text', () => {
  assert.deepEqual(specifiers("// import './a.js'\n/* import './b.js' */ import './c.js'"), ['./c.js']);
  assert.deepEqual(specifiers("const s = \"import './a.js'\"; const t = `import './b.js'`;"), []);
});

test('ignores methods that are called import or require', () => {
  assert.deepEqual(specifiers("loader.import('./a.js'); loader.require('./b.js');"), []);
});

test('reads imports inside template expressions', () => {
  assert.deepEqual(specifiers("const s = `${await import('./a.js')} ${`${{}}`} import './no.js'`; import('./b.js')"), ['./a.js', './b.js']);
});

test('skips regular expressions', () => {
  assert.deepEqual(specifiers("const quote = /['\"`]/; import('./a.js')"), ['./a.js']);
  assert.deepEqual(specifiers("text.split(/[/`]/); import('./a.js')"), ['./a.js']);
});

test('does not mistake a division for a regular expression', () => {
  assert.deepEqual(specifiers("const half = total / 2; import('./a.js'); const third = total / 3;"), ['./a.js']);
  assert.deepEqual(specifiers("const half = (a + b) / 2; import('./a.js'); const third = list[0] / 3;"), ['./a.js']);
});
