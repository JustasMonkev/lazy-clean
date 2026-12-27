import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPage } from '../src/page.mjs';
import { checkSettings } from '../src/settings.mjs';

const menu = [{ section: 'Lunch', items: [{ name: 'Soup & bread', price: 6.5, allergens: ['milk'] }] }];

test('shows names, prices and the theme', () => {
  const page = buildPage(menu, checkSettings({ title: 'Test', theme: 'chalk' }));
  assert.match(page, /data-theme="chalk"/u);
  assert.match(page, /Soup &amp; bread/u);
  assert.match(page, /€6\.50/u);
});

test('allergens are only shown when asked for', () => {
  assert.doesNotMatch(buildPage(menu, checkSettings({})), /milk/u);
  assert.match(buildPage(menu, checkSettings({ showAllergens: true })), /<small>milk<\/small>/u);
});
