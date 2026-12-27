import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { saveExport } from '../src/saveExport.js';

test('saving replaces the old file and leaves nothing behind', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ledger-'));
  t.after(() => rm(dir, { recursive: true }));
  const file = join(dir, 'march.csv');

  await saveExport(file, 'old');
  await saveExport(file, 'new');

  assert.equal(await readFile(file, 'utf8'), 'new');
  assert.deepEqual(await readdir(dir), ['march.csv']);
});

test('a write that fails is reported', async () => {
  await assert.rejects(saveExport('/no/such/folder/march.csv', 'x'), { code: 'ENOENT' });
});
