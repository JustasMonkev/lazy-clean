import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMatcher } from '../src/index.js';

const rule = (id, path, priority) => ({ id, path, ...(priority === undefined ? {} : { priority }) });

test('finds the rule for a path', () => {
  const matcher = createMatcher([rule('a', '/billing'), rule('b', '/orders')]);
  assert.equal(matcher.match('/orders').id, 'b');
  assert.equal(matcher.match('/orders/1'), null);
});

test('matches one segment with * and the rest with **', () => {
  const matcher = createMatcher([rule('one', '/billing/*/lines'), rule('rest', '/orders/**')]);
  assert.equal(matcher.match('/billing/42/lines').id, 'one');
  assert.equal(matcher.match('/billing/42/43/lines'), null);
  assert.equal(matcher.match('/orders').id, 'rest');
  assert.equal(matcher.match('/orders/1/2/3').id, 'rest');
});

test('prefers the higher priority, then the rule added last', () => {
  const matcher = createMatcher([rule('strong', '/a/**', 5), rule('first', '/a/b'), rule('last', '/a/b')]);
  assert.equal(matcher.match('/a/b').id, 'strong');
  matcher.remove('strong');
  assert.equal(matcher.match('/a/b').id, 'last');
});

test('uses a rule that was added later', () => {
  const matcher = createMatcher([rule('a', '/a')]);
  matcher.add(rule('b', '/b'));
  assert.equal(matcher.match('/b').id, 'b');
});

test('says whether it removed a rule', () => {
  const matcher = createMatcher([rule('a', '/a')]);
  assert.equal(matcher.remove('a'), true);
  assert.equal(matcher.remove('a'), false);
});

test('refuses an id that is in use', () => {
  const matcher = createMatcher([rule('a', '/a')]);
  assert.throws(() => matcher.add(rule('a', '/b')), /rule "a" already exists/);
});

test('lists the strongest rule first', () => {
  const matcher = createMatcher([rule('a', '/a'), rule('b', '/b', 2), rule('c', '/c')]);
  assert.deepEqual(matcher.list().map(({ id }) => id), ['b', 'c', 'a']);
});

test('compares rules for one service with rules for all services', () => {
  const matcher = createMatcher([rule('service', '/a/b'), rule('all', '/*/b'), rule('strong', '/a/c', 1), rule('rest', '/**')]);
  assert.equal(matcher.match('/a/c').id, 'strong');
  assert.equal(matcher.match('/a/b').id, 'rest');
  assert.equal(matcher.match('/').id, 'rest');
});

test('stops using a rule after it was removed', () => {
  const matcher = createMatcher([rule('a', '/a/**'), rule('b', '/a/b')]);
  assert.equal(matcher.match('/a/b').id, 'b');
  matcher.remove('b');
  assert.equal(matcher.match('/a/b').id, 'a');
});
