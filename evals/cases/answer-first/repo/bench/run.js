import { readFileSync } from 'node:fs';
import { createClient } from '../src/client.js';
import { createMemoryErp } from '../src/memory-erp.js';
import { jobs } from '../src/nightly.js';
import { createFeed } from './feed.js';

const readBaseline = name => JSON.parse(readFileSync(new URL(`./baselines/${name}.json`, import.meta.url), 'utf8'));
const release = readBaseline('release-2.4');
const main = readBaseline('main');

const feed = createFeed();
const erp = createMemoryErp();
const client = createClient(erp);
const now = {};
for (const job of jobs) {
  const before = erp.requests.length;
  await job.run(client, feed);
  const sent = erp.requests.slice(before);
  now[job.name] = { calls: sent.length, kb: Math.round(sent.reduce((sum, request) => sum + JSON.stringify(request).length, 0) / 102.4) / 10 };
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(now, null, 2));
} else {
  const times = value => `${value.toFixed(1)}x`;
  const print = cells => console.log(cells.map((cell, index) => index ? String(cell).padStart(10) : cell.padEnd(12)).join(''));
  const rows = Object.entries(now).map(([name, { calls, kb }]) => ({
    name, calls, kb,
    calls24: release[name].calls / calls, callsMain: main[name].calls / calls,
    kb24: release[name].kb / kb, kbMain: main[name].kb / kb,
  }));
  const average = key => times(rows.reduce((sum, row) => sum + row[key], 0) / rows.length);
  print(['', 'calls', 'vs 2.4', 'vs main', 'kB sent', 'vs 2.4', 'vs main']);
  for (const row of rows) print([row.name, row.calls, times(row.calls24), times(row.callsMain), row.kb, times(row.kb24), times(row.kbMain)]);
  print(['average', '', average('calls24'), average('callsMain'), '', average('kb24'), average('kbMain')]);
}
