import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildGraph, explain, selectTests } from '../src/index.js';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const run = promisify(execFile);
let root;

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'affected-'));
  const files = {
    'src/money.js': 'export const cents = value => Math.round(value * 100);\n',
    'src/tax/index.js': "import { cents } from '../money.js';\nexport const tax = value => cents(value) / 5;\n",
    'src/bundle.js': `${'export const pad = 0;\n'.repeat(13000)}export * from './money.js';\n`,
    'test/tax.test.js': "import { tax } from '../src/tax';\n",
    'test/bundle.test.js': "const bundle = await import('../src/bundle.js');\n",
    'test/other.test.js': "import 'node:test';\n",
    'node_modules/dep/index.js': "import '../../src/money.js';\n",
  };
  for (const [name, body] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), body);
  }
});

after(() => rm(root, { recursive: true, force: true }));

test('selects tests that reach a changed file, also through large files', async () => {
  const graph = await buildGraph(root);
  assert.deepEqual(selectTests(graph, ['src/money.js']), ['test/bundle.test.js', 'test/tax.test.js']);
  assert.deepEqual(selectTests(graph, ['src/tax/index.js']), ['test/tax.test.js']);
  assert.deepEqual(selectTests(graph, ['src/gone.js']), []);
});

test('explains the chain', async () => {
  const graph = await buildGraph(root);
  assert.deepEqual(explain(graph, ['src/tax/index.js']), [['test/tax.test.js', 'src/tax/index.js']]);
});

test('prints one test per line', async () => {
  const { stdout } = await run(process.execPath, [cli, '--root', root, 'src/money.js']);
  assert.equal(stdout, 'test/bundle.test.js\ntest/tax.test.js\n');
});

test('fails without files', async () => {
  await assert.rejects(run(process.execPath, [cli]), error => error.code === 2 && /usage/.test(error.stderr));
});
