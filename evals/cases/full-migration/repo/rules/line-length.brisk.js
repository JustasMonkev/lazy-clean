import { check, suite, test } from '#brisk';
import { parseLines } from '../src/parse.js';
import rule from './line-length.js';

const run = (text, max) => rule.check(parseLines(text), { max });

suite('line-length', () => {
  test('allows a line of exactly the limit', () => {
    check.is(run('1234 6789', 9).length, 0);
  });

  test('reports a line over the limit', () => {
    check.same(run('ok\n1234 67890', 9), [{ line: 2, message: 'has 10 characters, the limit is 9' }]);
  });

  test('ignores tables, code and lines that cannot break', () => {
    check.same(run('| a | b | c |\n```\nlong code line\n```\nabcdefghijkl', 9), []);
  });

  test('refuses a limit that is not a positive number', () => {
    check.throws(() => run('text', 0), '"max" must be a positive number, got 0');
    check.throws(() => run('text', '80'), 'got "80"');
  });
});
