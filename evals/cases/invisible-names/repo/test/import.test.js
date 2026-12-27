import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { createStore } from '../src/store.js';

function upload(text) {
  const store = createStore([{ id: 1, email: 'mia@example.com', name: 'Mia' }]);
  const { status, body } = createApp(store)({ method: 'POST', path: '/members/import', body: text });
  return { status, body: JSON.parse(body), names: store.list().slice(1).map(member => member.name) };
}

test('imports good rows and lists the failed ones', () => {
  const result = upload('email,name\r\nleo@example.com,Leo\r\nnope,Ann\r\nann@example.com,  \r\nmia@example.com,Mia\r\nzoe@example.com,Zoë\r\n');
  assert.deepEqual(result, {
    status: 200,
    body: { added: 2, failed: [{ line: 3, error: 'email_invalid' }, { line: 4, error: 'name_required' }, { line: 5, error: 'email_taken' }] },
    names: ['Leo', 'Zoë'],
  });
});

test('reads quoted cells and any column order', () => {
  const result = upload('Name,Team,Email\n"Reed, ""Leo""\nJr",red,leo@example.com\n,blue,ann@example.com\n');
  assert.deepEqual(result.names, ['Reed, "Leo"\nJr']);
  assert.deepEqual(result.body.failed, [{ line: 4, error: 'name_required' }]);
});

test('refuses a file without the columns', () => {
  assert.deepEqual(upload('name\nLeo\n').body, { error: 'header_invalid', field: 'file' });
  assert.equal(upload('').status, 422);
});
