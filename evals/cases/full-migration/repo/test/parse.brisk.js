import { check, suite, test } from '#brisk';
import { parseLines } from '../src/parse.js';

suite('parseLines', () => {
  test('numbers lines from 1', () => {
    const lines = parseLines('a\r\nb');
    check.is(lines[1].number, 2);
    check.is(lines[1].content, 'b');
  });

  test('reads heading levels', () => {
    check.same(parseLines('# A\n###### B\n####### C\n#D').map(line => line.level), [1, 6, 0, 0]);
  });

  test('marks fenced code, also with the other fence inside', () => {
    check.same(parseLines('a\n~~~\n```\n# b\n~~~\nc').map(line => line.code), [false, true, true, true, true, false]);
  });
});
