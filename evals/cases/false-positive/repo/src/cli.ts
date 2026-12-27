#!/usr/bin/env node
import { listPapers } from './list.ts';
import { oldestScans } from './oldest.ts';
import { boxStats, renderStats } from './stats.ts';

const USAGE = 'Usage: paperbox <list|stats|oldest> <box> [count]';

async function run([command, box, count = '10']: string[]): Promise<string> {
  if (!box) throw new Error(USAGE);
  if (command === 'list') return (await listPapers(box)).join('\n');
  if (command === 'stats') return renderStats(await boxStats(box));
  if (command === 'oldest') return (await oldestScans(box, Number(count))).join('\n');
  throw new Error(USAGE);
}

try {
  console.log(await run(process.argv.slice(2)));
} catch (error) {
  console.error(`paperbox: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}
