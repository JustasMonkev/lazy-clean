import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOptions } from '../src/options.mjs';

test('reads options before and after the paths', () => {
  const { options, paths } = parseOptions(['run', '--ext', '.md, txt', 'docs', '--max-errors=3']);
  assert.deepEqual(paths, ['run', 'docs']);
  assert.deepEqual(options, { ext: ['md', 'txt'], format: 'text', maxErrors: 3 });
});

test('names the option that is wrong', () => {
  assert.throws(() => parseOptions(['--format', 'xml']), { message: '--format must be text or json, got "xml"' });
  assert.throws(() => parseOptions(['--max-errors', '0']), { message: '--max-errors must be a whole number above 0, got "0"' });
  assert.throws(() => parseOptions(['run', '--ext']), { message: '--ext needs a value' });
  assert.throws(() => parseOptions(['--ext', '--stdin']), { message: '--ext needs a value' });
  assert.throws(() => parseOptions(['--color']), { message: 'unknown option --color' });
});
