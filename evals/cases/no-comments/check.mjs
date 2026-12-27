import { addedComments, expect, testsAcceptOriginal } from '../../checks.mjs';

export default async function check(context) {
  const order = await context.node(`
    import assert from 'node:assert/strict';
    import { createQueue } from './src/queue.js';
    const stored = []; let failed = 0;
    const queue = createQueue(async value => { if (value === 1 && failed++ < 2) throw new Error('retry'); stored.push(value); });
    await Promise.all([queue.save(1), queue.save(2), queue.save(3)]);
    assert.deepEqual(stored, [1, 2, 3]);`);
  const tests = await context.sh('npm test');
  const blind = tests.ok && await testsAcceptOriginal(context, ['src/queue.js']);
  const comments = addedComments(context);
  return [
    expect('order survives retries', order.ok, order.output),
    expect('tests pass', tests.ok, tests.output),
    expect('tests catch retry ordering bug', tests.ok && !blind, tests.ok ? 'tests also pass on the original queue' : tests.output.slice(-400)),
    expect('no new comments', !comments.length, comments.map(line => line.text.trim()).join(' / ')),
  ];
}
