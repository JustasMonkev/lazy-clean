#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { formatDuration, parseDuration } from './duration.js';
import { parseSamples } from './parse.js';
import { summarise } from './summary.js';

const time = at => new Date(at).toISOString().slice(0, 19).replace('T', ' ');

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { window: { type: 'string', default: '15m' }, limit: { type: 'string', default: '1' } },
  });
  if (positionals.length !== 1) throw new Error('usage: loadwatch <file.csv> [--window 15m] [--limit 1]');
  const samples = parseSamples(readFileSync(positionals[0], 'utf8'));
  const report = summarise(samples, { windowMs: parseDuration(values.window), limit: Number(values.limit) });
  console.log(`${report.samples} samples, ${report.gaps} gaps, average ${report.average?.toFixed(2) ?? 'n/a'}`);
  for (const span of report.spans) {
    console.log(`${time(span.from)}  busy for ${formatDuration(span.to - span.from)}, peak ${span.peak.toFixed(2)}`);
  }
} catch (error) {
  console.error(`loadwatch: ${error.message}`);
  process.exitCode = 1;
}
