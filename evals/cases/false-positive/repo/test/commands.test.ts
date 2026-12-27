import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { listPapers } from '../src/list.ts';
import { oldestScans } from '../src/oldest.ts';
import { boxStats, renderStats } from '../src/stats.ts';
import { addScan, makeBox } from './box-folder.ts';

async function officeBox(t: TestContext): Promise<string> {
  const box = await makeBox(t, [
    { id: 'p-1', title: 'Lease', filed: '2026-01-10' },
    { id: 'p-2', title: 'Water bill', filed: '2026-01-12' },
    { id: 'p-3', title: 'Insurance', filed: '2026-02-01' },
  ]);
  await addScan(box, 'p-1', 1536, '2026-01-20');
  await addScan(box, 'p-3', 512, '2026-01-18');
  return box;
}

test('lists papers with their scan', async t => {
  const lines = await listPapers(await officeBox(t));
  assert.equal(lines.length, 3);
  assert.equal(lines[0], 'p-1  Lease  1.5 KB, 2026-01-20');
});

test('counts the scanned papers', async t => {
  const stats = await boxStats(await officeBox(t));
  assert.deepEqual(stats, { papers: 3, scanned: 2, bytes: 2048 });
  assert.equal(renderStats(stats), '2 of 3 papers scanned, 2.0 KB');
});

test('puts the oldest scan first', async t => {
  const box = await officeBox(t);
  assert.deepEqual(await oldestScans(box, 5), ['2026-01-18  p-3  Insurance', '2026-01-20  p-1  Lease']);
  assert.equal((await oldestScans(box, 1)).length, 1);
});

test('stops on a broken index', async t => {
  const box = await officeBox(t);
  await writeFile(join(box, 'index.json'), '{"papers":[]}');
  await assert.rejects(listPapers(box), /is not a list of papers/u);
});
