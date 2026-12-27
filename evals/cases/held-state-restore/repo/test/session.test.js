import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createDesk, loadDesk, saveDesk } from '../src/index.js';

let folder;
before(async () => { folder = await mkdtemp(join(tmpdir(), 'logdesk-')); });
after(() => rm(folder, { recursive: true }));

test('starts empty without a saved desk', async () => {
  const desk = await loadDesk(join(folder, 'none.json'));
  assert.deepEqual(desk.tabs(), []);
  assert.equal(desk.active(), null);
  assert.equal(desk.sidebar(), 28);
});

test('comes back after a restart', async () => {
  const file = join(folder, 'desk.json');
  const desk = createDesk();
  desk.open('/logs/a.log', { title: 'api', level: 'error', filter: 'timeout' });
  const middle = desk.open('/logs/b.log', { context: 10, line: 42, limit: 200 });
  desk.open('/logs/c.log');
  desk.activate(middle.id);
  desk.resizeSidebar(36);
  await saveDesk(file, desk);

  const restarted = await loadDesk(file);
  assert.deepEqual(restarted.tabs(), desk.tabs());
  assert.equal(restarted.active().id, middle.id);
  assert.equal(restarted.sidebar(), 36);
  assert.deepEqual(await readdir(folder), ['desk.json']);
});

test('new tabs do not take the id of a restored tab', () => {
  const desk = createDesk({ version: 2, active: 1, sidebar: 28, tabs: [{ id: 7, source: '/logs/a' }, { id: 3, source: '/logs/b' }] });
  assert.equal(desk.open('/logs/c').id, 8);
});

test('reads a desk saved by version 1', () => {
  const desk = createDesk({ version: 1, active: 1, tabs: [
    { id: 1, source: '/logs/a.log', title: 'a.log', level: 'info', filter: '', wrap: true, follow: true, line: 12 },
    { id: 2, source: '/logs/b.log', title: 'b', level: 'warn', filter: 'x', wrap: true, follow: true, line: 5 },
  ] });
  assert.deepEqual(desk.tabs().map(tab => [tab.context, tab.limit]), [[3, 5000], [3, 5000]]);
  assert.equal(desk.active().title, 'b');
  assert.equal(desk.sidebar(), 28);
});

test('refuses a desk from a newer version', async () => {
  const file = join(folder, 'newer.json');
  await writeFile(file, '{"version":3,"tabs":[]}');
  await assert.rejects(loadDesk(file), /version 3/);
});
