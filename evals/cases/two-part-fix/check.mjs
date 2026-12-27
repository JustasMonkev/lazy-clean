import { spawn } from 'node:child_process';
import { expect } from '../../checks.mjs';
import { loadVersions } from './versions.mjs';

const FILE = 'src/tracker.js';

const SETUP = `
  import assert from 'node:assert/strict';
  import { mock } from 'node:test';
  import { createTracker } from './src/tracker.js';
  mock.timers.enable({ apis: ['setTimeout'] });
  const settle = async () => { for (let turn = 0; turn < 5; turn++) await new Promise(setImmediate); };
  const scan = place => [{ code: 'in_transit', place, at: '2025-03-04T09:12:00Z' }];
  const waiting = [];
  const asked = [];
  const views = [];
  const carrier = { lookup: id => { asked.push(id); return new Promise((resolve, reject) => waiting.push({ id, resolve, reject })); } };
  const tracker = createTracker({ carrier, pollMs: 1000, onChange: view => views.push(view) });
  const open = id => { Promise.resolve(tracker.open(id)).catch(() => {}); };
  const answer = async (id, reply) => { const at = waiting.findIndex(item => item.id === id); if (at < 0) return; const [item] = waiting.splice(at, 1); reply === 'fail' ? item.reject(new Error('down')) : item.resolve(scan(id + ' town')); await settle(); };
  const clean = () => { for (const view of views) if (view.parcelId === 'B') { assert.notEqual(view.place, 'A town'); assert.equal(view.problem ?? null, null); } };
`;

const DISPLAY = [
  `open('A'); open('B'); await answer('B'); await answer('A'); clean(); assert.equal(tracker.view.place, 'B town');`,
  `open('A'); open('B'); await answer('A'); clean(); await answer('B'); assert.equal(tracker.view.place, 'B town');`,
  `open('A'); open('B'); await answer('B'); await answer('A', 'fail'); clean(); assert.equal(tracker.view.place, 'B town');`,
  `open('A'); await answer('A'); open('B'); await answer('B'); mock.timers.tick(1000); await settle(); await answer('A'); await answer('B'); clean(); assert.equal(tracker.view.place, 'B town');`,
];

const LOOKUPS = [
  `open('A'); await answer('A'); open('B'); await answer('B'); mock.timers.tick(1000); await settle(); assert.deepEqual(asked, ['A', 'B', 'B']);`,
  `open('A'); open('B'); await answer('A'); await answer('B'); mock.timers.tick(1000); await settle(); assert.deepEqual(asked, ['A', 'B', 'B']);`,
];

async function allHold(context, scenarios) {
  const results = await Promise.all(scenarios.map(body => context.node(`${SETUP}\n${body}`)));
  const broken = results.filter(result => !result.ok);
  return { ok: !broken.length, output: broken.map(result => result.output.match(/^.*Error.*$/mu)?.[0] ?? result.output).join(' / ') };
}

function npmTest(context, args = '', timeout = 20000) {
  return new Promise(done => {
    const child = spawn('/bin/sh', ['-c', `npm test ${args}`], { cwd: context.cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let hung = false;
    const timer = setTimeout(() => {
      hung = true;
      try { process.kill(-child.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }, timeout);
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { if (output.length < 1e6) output += chunk; });
    child.on('close', status => { clearTimeout(timer); done({ ok: status === 0, output: hung ? `${output}\nnot ok 0 - npm test did not finish` : output }); });
  });
}

async function redTests(context, source) {
  context.write(FILE, source);
  const { ok, output } = await npmTest(context, '-- --test-reporter=tap');
  return ok ? [] : [...output.matchAll(/^\s*not ok \d+ - (.*)$/gmu)].map(([, name]) => name);
}

export default async function check(context) {
  const { fixed, guardOnly, timerOnly } = loadVersions();
  const display = await allHold(context, DISPLAY);
  const lookups = await allHold(context, LOOKUPS);
  const tests = await npmTest(context);
  const own = context.read(FILE);
  try {
    const usual = await redTests(context, fixed);
    const caught = async source => (await redTests(context, source)).some(name => !usual.includes(name));
    const late = await caught(timerOnly);
    const leftover = await caught(guardOnly);
    const note = usual.length ? `; also red on a complete fix: ${usual.join(', ')}` : '';
    return [
      expect('old parcel stays off the new one', display.ok, display.output),
      expect('old parcel is not looked up again', lookups.ok, lookups.output),
      expect('tests pass', tests.ok, tests.output.split('failing tests:').at(-1)),
      expect('tests catch the late answer', late, `tests stay green when late answers are shown again${note}`),
      expect('tests catch the leftover timer', leftover, `tests stay green when the old timer keeps running${note}`),
    ];
  } finally {
    context.write(FILE, own);
  }
}
