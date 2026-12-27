import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDesk, describeTab } from '../src/index.js';

const titles = desk => desk.tabs().map(tab => tab.title);

test('opens a log with the new-tab settings', () => {
  const desk = createDesk();
  const tab = desk.open('/var/log/syslog', { level: 'warn' });
  assert.deepEqual(tab, {
    id: 1, source: '/var/log/syslog', title: 'syslog', level: 'warn', filter: '',
    wrap: true, follow: true, context: 3, line: null, limit: 5000,
  });
  assert.deepEqual(desk.active(), tab);
});

test('refuses settings it does not know', () => {
  const desk = createDesk();
  const { id } = desk.open('/var/log/syslog');
  assert.throws(() => desk.set(id, { colour: 'red' }), /Unknown tab setting: colour/);
  assert.throws(() => desk.set(id, { level: 'loud' }), /Unknown level: loud/);
});

test('undo takes back the last change of a tab that is still open', () => {
  const desk = createDesk();
  const first = desk.open('/var/log/a.log');
  const second = desk.open('/var/log/b.log');
  desk.set(first.id, { filter: 'timeout', context: 8 });
  desk.set(second.id, { level: 'error' });
  desk.close(second.id);
  assert.equal(desk.undo(), true);
  assert.deepEqual(desk.tabs(), [first]);
  assert.equal(desk.undo(), false);
});

test('closing the front tab shows its neighbour', () => {
  const desk = createDesk();
  const [a, b, c] = ['a', 'b', 'c'].map(name => desk.open(`/logs/${name}`));
  desk.activate(b.id);
  desk.close(b.id);
  assert.equal(desk.active().id, c.id);
  desk.close(c.id);
  assert.equal(desk.active().id, a.id);
  desk.close(a.id);
  assert.equal(desk.active(), null);
});

test('reopens closed tabs, last one first', () => {
  const desk = createDesk();
  const [, b, c] = ['a', 'b', 'c', 'd'].map(name => desk.open(`/logs/${name}`));
  desk.set(b.id, { filter: 'GET', level: 'error' });
  desk.close(c.id);
  desk.close(b.id);
  assert.equal(desk.reopen().filter, 'GET');
  assert.deepEqual(titles(desk), ['a', 'b', 'd']);
  desk.reopen();
  assert.deepEqual(titles(desk), ['a', 'b', 'c', 'd']);
  assert.equal(desk.active().id, c.id);
  assert.equal(desk.reopen(), null);
});

test('tells subscribers about changes until they stop', () => {
  const desk = createDesk();
  let calls = 0;
  const stop = desk.subscribe(() => { calls += 1; });
  desk.open('/logs/a');
  desk.resizeSidebar(40);
  stop();
  desk.resizeSidebar(30);
  assert.equal(calls, 2);
  assert.equal(desk.sidebar(), 30);
});

test('describes a tab in one line', () => {
  const tab = createDesk().open('/logs/api.log', { filter: '500', line: 119 });
  assert.equal(describeTab(tab), '#1 api.log, info, line 120, last 5000 lines, "500" with 3 around');
});
