import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { scanInfo, scanPath } from '../src/scans.ts';
import { addScan, makeBox } from './box-folder.ts';

test('reads the size and time of a scan', async t => {
  const box = await makeBox(t, []);
  await addScan(box, 'p-1', 2048, '2026-01-15');
  assert.deepEqual(await scanInfo(box, 'p-1'), {
    file: scanPath(box, 'p-1'),
    bytes: 2048,
    scannedAt: Date.parse('2026-01-15'),
  });
});

test('a paper without a scan is empty', async t => {
  const box = await makeBox(t, []);
  assert.equal((await scanInfo(box, 'p-1')).bytes, 0);
});

test('a scan that cannot be reached is empty too', async t => {
  const box = await makeBox(t, []);
  await writeFile(join(box, 'papers', 'p-1'), '');
  assert.equal((await scanInfo(box, 'p-1')).bytes, 0);
});
