import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';
import type { Paper } from '../src/box.ts';
import { scanPath } from '../src/scans.ts';

export async function makeBox(t: TestContext, papers: Paper[]): Promise<string> {
  const box = await mkdtemp(join(tmpdir(), 'paperbox-'));
  t.after(() => rm(box, { recursive: true, force: true }));
  await mkdir(join(box, 'papers'));
  await writeFile(join(box, 'index.json'), JSON.stringify(papers));
  return box;
}

export async function addScan(box: string, id: string, bytes: number, day: string): Promise<void> {
  const file = scanPath(box, id);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, Buffer.alloc(bytes));
  await utimes(file, new Date(day), new Date(day));
}
