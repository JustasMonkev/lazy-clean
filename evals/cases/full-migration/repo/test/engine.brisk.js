import { check, suite, test } from '#brisk';
import { formatProblems, lint } from '../src/index.js';

const text = '# A\n### B https://example.com\n';

suite('lint', () => {
  test('runs all rules and sorts by line and rule', async () => {
    const problems = await lint(text);
    check.same(problems.map(problem => problem.rule), ['bare-url', 'heading-order']);
    check.is(problems[0].line, 2);
  });

  test('skips a rule that is turned off', async () => {
    check.is((await lint(text, { 'bare-url': false })).length, 1);
  });

  test('passes options to a rule', async () => {
    const problems = await lint('some words here', { 'line-length': { max: 5 } });
    check.is(problems[0].message, 'has 15 characters, the limit is 5');
  });

  test('explains bad options', async () => {
    await check.rejects(lint('a', { 'line-length': { max: -1 } }), 'must be a positive number, got -1');
  });
});

suite('formatProblems', () => {
  test('prints one line per problem', async () => {
    check.is(formatProblems('a.md', await lint(text)),
      'a.md:2  bare-url  put <https://example.com> in angle brackets\na.md:2  heading-order  jumps from h1 to h3');
  });
});
