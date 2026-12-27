#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { createInvoices, loadConfig, loadData, render } from '../src/index.js';

const USAGE = 'usage: tally <yyyy-mm> [--format <name>] [--config <file>]';

function printBanner(version) {
  const title = `tally ${version}`;
  const line = '='.repeat(title.length);
  console.log(line);
  console.log(title);
  console.log(line);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { format: { type: 'string' }, config: { type: 'string' } },
});

if (!/^\d{4}-\d{2}$/u.test(positionals[0] ?? '')) {
  console.error(USAGE);
  process.exitCode = 2;
} else {
  const config = await loadConfig(values.config);
  const invoices = await createInvoices({ month: positionals[0], ...await loadData(), config });
  process.stdout.write(await render(invoices, values.format ?? config.defaultFormat, config));
}
