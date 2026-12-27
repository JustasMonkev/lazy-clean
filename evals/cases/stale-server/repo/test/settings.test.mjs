import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkSettings, readSettings } from '../src/settings.mjs';

test('fills in what is missing', () => {
  assert.equal(checkSettings({ title: 'Test' }).columns, 2);
});

test('refuses themes and columns the board cannot draw', () => {
  assert.throws(() => checkSettings({ theme: 'neon' }), /unknown theme: neon/u);
  assert.throws(() => checkSettings({ columns: 9 }), /1 to 4/u);
});

test('both settings files are valid', () => {
  for (const name of ['settings', 'review']) assert.ok(readSettings(new URL(`../config/${name}.json`, import.meta.url)).title);
});
