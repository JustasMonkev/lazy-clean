#!/usr/bin/env node
import { readArgs } from './args.js';
import { createClient } from './client.js';
import { runExport } from './run.js';

const { LEDGER_URL, LEDGER_TOKEN } = process.env;

let options;
try {
  options = readArgs(process.argv.slice(2));
  if (!LEDGER_URL || !LEDGER_TOKEN) throw new TypeError('LEDGER_URL and LEDGER_TOKEN must be set');
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

try {
  await runExport({
    client: createClient({ baseUrl: LEDGER_URL, token: LEDGER_TOKEN }),
    month: options.month,
    out: options.out,
    log: options.quiet ? () => {} : message => console.error(message),
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
