#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { run } from '../src/cli.js';

const file = process.env.CATALOG_DATA ?? fileURLToPath(new URL('../data/products.json', import.meta.url));

process.exitCode = run(process.argv.slice(2), file, {
  out: text => process.stdout.write(`${text}\n`),
  err: text => process.stderr.write(`${text}\n`),
});
