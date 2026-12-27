import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { createApp } from '../src/app.js';
import { createStore } from '../src/store.js';

let store;
let app;

beforeEach(() => {
  store = createStore([{ id: 1, email: 'mia@example.com', name: 'Mia' }]);
  app = createApp(store);
});

const send = (method, path, value) => {
  const { status, body } = app({ method, path, body: JSON.stringify(value) });
  return { status, body: JSON.parse(body) };
};

test('signs up a member and trims the name', () => {
  const answer = send('POST', '/members', { email: 'Leo@Example.com', name: '  Leo  ' });
  assert.deepEqual(answer, { status: 201, body: { id: 2, email: 'leo@example.com', name: 'Leo' } });
});

test('refuses a missing or empty name', () => {
  for (const name of [undefined, null, 7, '', '   ', '\t\n']) {
    assert.deepEqual(send('POST', '/members', { email: 'leo@example.com', name }), { status: 422, body: { error: 'name_required', field: 'name' } });
  }
  assert.equal(store.list().length, 1);
});

test('counts the length of a name like a reader', () => {
  assert.equal(send('POST', '/members', { email: 'a@example.com', name: 'e\u0301'.repeat(60) }).status, 201);
  assert.deepEqual(send('POST', '/members', { email: 'b@example.com', name: 'x'.repeat(61) }), { status: 422, body: { error: 'name_too_long', field: 'name' } });
});

test('refuses a bad or used email', () => {
  assert.equal(send('POST', '/members', { email: 'leo', name: 'Leo' }).body.error, 'email_invalid');
  assert.equal(send('POST', '/members', { email: 'MIA@example.com', name: 'Mia' }).body.error, 'email_taken');
});

test('renames a member', () => {
  assert.deepEqual(send('PATCH', '/members/1', { name: 'Mia K.' }), { status: 200, body: { id: 1, email: 'mia@example.com', name: 'Mia K.' } });
  assert.deepEqual(send('PATCH', '/members/1', { name: ' ' }), { status: 422, body: { error: 'name_required', field: 'name' } });
  assert.deepEqual(send('PATCH', '/members/9', { name: 'Leo' }), { status: 404, body: { error: 'member_not_found' } });
  assert.equal(store.find(1).name, 'Mia K.');
});

test('shows the members in order and escapes names', () => {
  send('POST', '/members', { email: 'leo@example.com', name: '<Leo>' });
  const { body } = app({ method: 'GET', path: '/members' });
  assert.match(body, /Members \(2\)/);
  assert.ok(body.indexOf('&lt;Leo&gt;') < body.indexOf('Mia'));
});
