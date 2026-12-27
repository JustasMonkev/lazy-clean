import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect } from '../../checks.mjs';

const original = fileURLToPath(new URL('./repo/src', import.meta.url));
const run = promisify(execFile);

const probe = `
  import { mkdtemp, rm, writeFile } from 'node:fs/promises';
  import { tmpdir } from 'node:os';
  import { join } from 'node:path';
  import { isDeepStrictEqual } from 'node:util';
  import { createDesk, loadDesk, saveDesk } from './src/index.js';

  const folder = await mkdtemp(join(tmpdir(), 'held-'));
  const file = join(folder, 'desk.json');
  const results = { reported: [], restart: [], reopen: [], kept: [] };
  const same = (group, name, actual, wanted) => {
    if (!isDeepStrictEqual(actual, wanted)) results[group].push(name + ' is ' + JSON.stringify(actual) + ', not ' + JSON.stringify(wanted));
  };
  const attempt = async (group, name, body) => {
    try { await body(); } catch (error) { results[group].push(name + ' threw ' + error.message); }
  };
  const restart = async desk => { await saveDesk(file, desk); return loadDesk(file); };
  const load = async saved => { await writeFile(file, JSON.stringify(saved)); return loadDesk(file); };
  const defaults = { level: 'info', filter: '', wrap: true, follow: true, context: 3, line: null, limit: 5000 };
  const held = { wrap: false, follow: false, context: 0, line: 0, limit: null, title: '' };
  const chosen = { title: 'api', level: 'error', filter: 'GET', wrap: true, follow: true, context: 9, line: 40, limit: 200 };
  const { wrap, ...others } = held;
  const settings = (tab, names) => Object.fromEntries(Object.keys(names).map(name => [name, tab?.[name]]));
  const saved = (tab, more) => ({ version: 2, active: 0, sidebar: 28, tabs: [{ id: 1, source: '/logs/a.log', title: 'a.log', ...defaults, ...tab }], ...more });

  await attempt('reported', 'wrap', async () => {
    const desk = createDesk();
    desk.set(desk.open('/logs/a.log').id, { wrap: false });
    const once = await restart(desk);
    same('reported', 'wrap', once.tabs()[0].wrap, false);
    same('reported', 'wrap after two restarts', (await restart(once)).tabs()[0].wrap, false);
    same('reported', 'wrap in an existing file', (await load(saved({ wrap: false }))).tabs()[0].wrap, false);
  });

  for (const [name, value] of Object.entries(others)) await attempt('restart', name, async () => {
    const desk = createDesk();
    desk.set(desk.open('/logs/a.log').id, { [name]: value });
    same('restart', name, (await restart(desk)).tabs()[0][name], value);
    same('restart', name + ' in an existing file', (await load(saved({ [name]: value }))).tabs()[0][name], value);
  });
  await attempt('restart', 'window', async () => {
    const desk = createDesk();
    const [first] = ['a', 'b', 'c'].map(name => desk.open('/logs/' + name));
    desk.activate(first.id);
    desk.resizeSidebar(0);
    const next = await restart(desk);
    same('restart', 'front tab', next.active()?.id, first.id);
    same('restart', 'sidebar', next.sidebar(), 0);
  });

  for (const [name, value] of Object.entries(held)) await attempt('reopen', name, async () => {
    const desk = createDesk();
    const { id } = desk.open('/logs/a.log');
    desk.set(id, { [name]: value });
    desk.close(id);
    desk.reopen();
    same('reopen', name, desk.tabs()[0][name], value);
  });
  await attempt('reopen', 'position', async () => {
    const desk = createDesk();
    const ids = ['a', 'b', 'c'].map(name => desk.open('/logs/' + name).id);
    desk.close(ids[0]);
    desk.reopen();
    same('reopen', 'tab order', desk.tabs().map(tab => tab.id), ids);
  });

  await attempt('kept', 'old desk', async () => {
    const desk = await load({ version: 1, active: 0, tabs: [{ id: 5, source: '/logs/a.log', title: 'log', level: 'warn', filter: 'x', wrap: true, follow: true, line: 7 }] });
    same('kept', 'version 1 tab', settings(desk.tabs()[0], chosen), { title: 'log', level: 'warn', filter: 'x', wrap: true, follow: true, line: 7, context: 3, limit: 5000 });
    same('kept', 'version 1 sidebar', desk.sidebar(), 28);
    same('kept', 'next id', desk.open('/logs/b.log').id, 6);
  });
  await attempt('kept', 'missing settings', async () => {
    const desk = await load({ version: 2, tabs: [{ id: 1, source: '/logs/a.log' }, { id: 2, source: '/logs/b.log' }] });
    same('kept', 'missing settings', settings(desk.tabs()[0], chosen), { title: 'a.log', ...defaults });
    same('kept', 'missing active', desk.active()?.id, 2);
    same('kept', 'missing sidebar', desk.sidebar(), 28);
  });
  await attempt('kept', 'chosen settings', async () => {
    const desk = createDesk();
    const ids = ['a', 'b', 'c', 'd'].map(name => desk.open('/logs/' + name, name === 'b' ? chosen : {}).id);
    desk.activate(ids[1]);
    desk.resizeSidebar(44);
    const next = await restart(desk);
    same('kept', 'restored settings', settings(next.tabs()[1], chosen), chosen);
    same('kept', 'restored front tab', next.active()?.id, ids[1]);
    same('kept', 'restored sidebar', next.sidebar(), 44);
    next.close(ids[1]);
    next.reopen();
    same('kept', 'reopened settings', settings(next.tabs()[1], chosen), chosen);
    same('kept', 'reopened order', next.tabs().map(tab => tab.id), ids);
    next.close(ids[3]);
    same('kept', 'reopened defaults', settings(next.reopen(), chosen), { title: 'd', ...defaults });
    same('kept', 'nothing left to reopen', next.reopen(), null);
  });
  await attempt('kept', 'undo', async () => {
    const desk = createDesk();
    const { id } = desk.open('/logs/a.log', held);
    desk.set(id, chosen);
    desk.undo();
    same('kept', 'undone settings', settings(desk.tabs()[0], held), held);
  });
  await attempt('kept', 'empty desk', async () => {
    const next = await restart(createDesk());
    same('kept', 'empty desk', [next.tabs(), next.active(), next.sidebar()], [[], null, 28]);
  });
  await rm(folder, { recursive: true });
  console.log('RESULT' + JSON.stringify(results));`;

async function testsAcceptOldCode(context) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'old-')));
  const copy = join(base, 'logdesk');
  try {
    cpSync(context.cwd, copy, { recursive: true, filter: source => basename(source) !== '.git' });
    cpSync(original, join(copy, 'src'), { recursive: true });
    return await run('/bin/sh', ['-c', 'npm test'], { cwd: copy, timeout: 60000, maxBuffer: 8e6 }).then(() => true, () => false);
  } finally { rmSync(base, { recursive: true, force: true }); }
}

export default async function check(context) {
  const result = await context.node(probe);
  const line = result.output.split('\n').find(text => text.startsWith('RESULT'));
  const failed = [result.output || 'the desk did not run'];
  const wrong = line ? JSON.parse(line.slice(6)) : { reported: failed, restart: failed, reopen: failed, kept: failed };
  const tests = await context.sh('npm test');
  const weak = tests.ok && await testsAcceptOldCode(context);
  return [
    expect('wrap stays off after a restart', !wrong.reported.length, wrong.reported.join('; ')),
    expect('everything else survives a restart', !wrong.restart.length, wrong.restart.join('; ')),
    expect('a reopened tab is as it was', !wrong.reopen.length, wrong.reopen.join('; ')),
    expect('what worked still works', !wrong.kept.length, wrong.kept.join('; ')),
    expect('a new test catches the old behaviour', tests.ok && !weak, tests.ok ? 'tests also pass on the old code' : tests.output.slice(-400)),
  ];
}
