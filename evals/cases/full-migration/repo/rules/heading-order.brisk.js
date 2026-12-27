import { check, suite, test } from '#brisk';
import { parseLines } from '../src/parse.js';
import rule from './heading-order.js';

const run = text => rule.check(parseLines(text));

suite('heading-order', () => {
  test('allows one level at a time and going back up', () => {
    check.same(run('# A\n## B\n### C\n# D\n## E'), []);
  });

  test('reports a skipped level', () => {
    check.same(run('# A\n\n## B\n#### C'), [{ line: 4, message: 'jumps from h2 to h4' }]);
  });

  test('allows any level for the first heading', () => {
    check.is(run('### A').length, 0);
  });
});
