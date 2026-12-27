import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runExport } from '../src/run.js';

test('a ready export is downloaded and saved', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ledger-'));
  t.after(() => rm(dir, { recursive: true }));
  const out = join(dir, 'march.csv');
  const lines = [];
  const client = {
    startExport: async () => 'ex-7',
    readExport: async () => ({ state: 'ready', fileUrl: '/files/7' }),
    download: async () => Buffer.from('a,b\n'),
  };

  await runExport({ client, month: '2025-03', out, log: line => lines.push(line) });

  assert.equal(await readFile(out, 'utf8'), 'a,b\n');
  assert.deepEqual(lines, ['Export ex-7 started', `Saved ${out} (4 bytes)`]);
});
