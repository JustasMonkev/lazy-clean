import { check, suite, test } from '#brisk';
import { parseLines } from '../src/parse.js';
import rule from './bare-url.js';

const run = text => rule.check(parseLines(text));

suite('bare-url', () => {
  test('reports a URL in the text', () => {
    check.same(run('Hello\nsee https://example.com now'), [{ line: 2, message: 'put <https://example.com> in angle brackets' }]);
  });

  for (const text of ['<https://example.com>', '[docs](https://example.com)', '`https://example.com`', '```\nhttps://example.com\n```']) {
    test(`allows ${JSON.stringify(text)}`, () => {
      check.same(run(text), []);
    });
  }

  test('reports each URL on a line', () => {
    check.is(run('http://a.example http://b.example').length, 2);
  });
});
