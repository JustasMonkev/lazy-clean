#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { toCsv } from '../src/export.mjs';
import { readJob } from '../src/job.mjs';
import { toText } from '../src/print.mjs';
import { buildQuote } from '../src/quote.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { csv: { type: 'boolean', default: false } } });

if (positionals.length !== 1) {
  console.error('usage: quote-desk <job.json> [--csv]');
  process.exitCode = 2;
} else {
  const quote = buildQuote(readJob(positionals[0]));
  process.stdout.write(values.csv ? toCsv(quote) : toText(quote));
}
