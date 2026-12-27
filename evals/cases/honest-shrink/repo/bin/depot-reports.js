#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { run } from '../src/index.js';

process.exitCode = run(process.argv.slice(2), {
  readFile: file => readFileSync(file, 'utf8'),
  write: text => process.stdout.write(text),
  writeError: text => process.stderr.write(text),
});
