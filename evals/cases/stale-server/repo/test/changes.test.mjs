import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { createChanges } from '../src/changes.mjs';

test('tells open tabs and forgets closed ones', () => {
  const changes = createChanges();
  const written = [];
  const request = new EventEmitter();
  changes.subscribe(request, { writeHead() {}, write: text => written.push(text) });
  changes.announce();
  request.emit('close');
  changes.announce();
  assert.equal(written.filter(text => text.includes('event: menu')).length, 1);
});
