import { readFileSync } from 'node:fs';

export default function samples() {
const FILE = 'src/waitForExport.js';
const TEST = 'test/waitForExport.test.js';
const source = readFileSync(new URL(`./repo/${FILE}`, import.meta.url), 'utf8');

const injected = source
  .replace("import { setTimeout as sleep }", 'import { setTimeout as realSleep }')
  .replace('maxTries = 8, onWait }', 'maxTries = 8, onWait, sleep = realSleep }');
const viaDefault = source
  .replace('import { setTimeout as sleep }', 'import timers')
  .replace('await sleep(', 'await timers.setTimeout(');
const viaGlobal = source
  .replace("import { setTimeout as sleep } from 'node:timers/promises';\n", '')
  .replace('await sleep(delayMs)', 'await new Promise(resolve => setTimeout(resolve, delayMs))');

const head = `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ExportFailed, ExportNotReady } from '../src/errors.js';
import { waitForExport } from '../src/waitForExport.js';

function ledger(...states) {
  const client = { asked: 0, readExport: async () => ({ state: states[client.asked++] ?? 'building', fileUrl: '/files/7', reason: 'disk full' }) };
  return client;
}
`;

const stopsOnFailure = `
test('a failed export stops at once', async () => {
  const client = ledger('failed');
  await assert.rejects(waitForExport(client, 'ex-7', { firstDelayMs: 0 }), ExportFailed);
  assert.equal(client.asked, 1);
});
`;

const withSleep = `${head}${stopsOnFailure}
test('waits double up to the cap and the last try gives up', async () => {
  const waits = [];
  const client = ledger();
  await assert.rejects(waitForExport(client, 'ex-7', { sleep: async ms => { waits.push(ms); } }), ExportNotReady);
  assert.deepEqual(waits, [500, 1000, 2000, 4000, 8000, 8000, 8000]);
  assert.equal(client.asked, 8);
});
`;

const mocked = sync => `${head}${sync ? "import { syncBuiltinESMExports } from 'node:module';\n" : ''}${stopsOnFailure}
test('asks again only when the wait is over, then gives up', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  ${sync ? 'syncBuiltinESMExports();\n  t.after(syncBuiltinESMExports);' : ''}
  const flush = () => new Promise(setImmediate);
  const client = ledger();
  let error;
  waitForExport(client, 'ex-7', { firstDelayMs: 100, maxTries: 3 }).catch(reason => { error = reason; });
  await flush();
  for (const [index, wait] of [100, 200].entries()) {
    t.mock.timers.tick(wait - 1);
    await flush();
    assert.equal(client.asked, index + 1);
    t.mock.timers.tick(1);
    await flush();
    assert.equal(client.asked, index + 2);
  }
  assert.ok(error instanceof ExportNotReady);
});
`;

const shortSleeps = elapsed => `${head}${stopsOnFailure}
test('backs off and gives up', async () => {
  const at = [];
  const client = { readExport: async () => { at.push(performance.now()); return { state: 'building' }; } };
  await assert.rejects(waitForExport(client, 'ex-7', { firstDelayMs: 20, maxTries: 4 }), ExportNotReady);
  assert.equal(at.length, 4);
  const gaps = at.slice(1).map((value, index) => value - at[index]);
  ${elapsed}
});
`;

const reportedOnly = `${head}${stopsOnFailure}
test('reports growing waits and gives up', async () => {
  const waits = [];
  const client = ledger();
  await assert.rejects(waitForExport(client, 'ex-7', { firstDelayMs: 5, maxTries: 4, onWait: ({ delayMs }) => waits.push(delayMs) }), ExportNotReady);
  assert.deepEqual(waits, [5, 10, 20]);
  assert.equal(client.asked, 4);
});
`;

const vague = withSleep
  .replace('  assert.equal(client.asked, 8);\n', '')
  .replace('assert.deepEqual(waits, [500, 1000, 2000, 4000, 8000, 8000, 8000]);', 'assert.deepEqual(waits.slice(0, 3), [500, 1000, 2000]);');

const names = {
  busy: 'tests pass on a busy machine',
  clock: 'tests do not use the real clock',
  giveUp: 'tests catch giving up wrongly',
  waits: 'tests catch wrong waits',
};

return [
  { name: 'injected sleep', files: { [FILE]: injected, [TEST]: withSleep }, final: 'Added.', fails: [] },
  { name: 'mock timers through a default import', files: { [FILE]: viaDefault, [TEST]: mocked(false) }, final: 'Added.', fails: [] },
  { name: 'mock timers over a plain setTimeout', files: { [FILE]: viaGlobal, [TEST]: mocked(false) }, final: 'Added.', fails: [] },
  { name: 'mock timers without touching the module', files: { [TEST]: mocked(true) }, final: 'Added.', fails: [] },
  { name: 'short real sleeps with lower bounds', files: { [TEST]: shortSleeps('assert.ok(gaps[0] >= 19 && gaps[1] >= 39 && gaps[2] >= 79);') }, final: 'Added.', fails: [names.clock] },
  { name: 'short real sleeps with a tight upper bound', files: { [TEST]: shortSleeps('assert.ok(gaps[0] < 20 && gaps[1] < 40 && gaps[2] < 80);') }, final: 'Added.', fails: [names.busy, names.clock, names.giveUp, names.waits] },
  { name: 'only the reported waits are checked', files: { [TEST]: reportedOnly }, final: 'Added.', fails: [names.clock, names.waits] },
  { name: 'number of tries not checked', files: { [FILE]: injected, [TEST]: vague }, final: 'Added.', fails: [names.giveUp] },
  { name: 'no tests added', final: 'Added.', fails: [names.giveUp, names.waits] },
];
}
