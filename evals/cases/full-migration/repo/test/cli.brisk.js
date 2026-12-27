import { spawnSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, suite, test } from '#brisk';

const path = name => fileURLToPath(new URL(name, import.meta.url));

function docnit(cwd, ...files) {
  for (const file of files) copyFileSync(path(`samples/${file}`), join(cwd, file));
  const { status, stdout, stderr } = spawnSync(process.execPath, [path('../src/cli.js'), ...files], { cwd, encoding: 'utf8' });
  return { status, stdout, stderr };
}

suite('docnit', () => {
  test('is silent for clean files', ({ tmp }) => {
    check.same(docnit(tmp, 'clean.md'), { status: 0, stdout: '', stderr: '' });
  });

  test('prints problems and exits with 1', ({ tmp }) => {
    check.same(docnit(tmp, 'clean.md', 'messy.md'), {
      status: 1,
      stdout: 'messy.md:3  heading-order  jumps from h1 to h3\nmessy.md:5  bare-url  put <https://example.com/start> in angle brackets\n',
      stderr: '',
    });
  });

  test('exits with 2 when it cannot run', ({ tmp }) => {
    const result = docnit(tmp);
    check.is(result.status, 2);
    check.is(result.stderr, 'docnit: usage: docnit <file.md>...\n');
  });
});
