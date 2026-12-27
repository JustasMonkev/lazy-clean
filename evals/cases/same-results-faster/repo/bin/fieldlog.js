#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { JournalError, loadJournal } from '../src/index.js';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('usage: fieldlog <file>...');
  process.exit(2);
}

for (const file of files) {
  try {
    const { device, entries, ignored } = loadJournal(readFileSync(file, 'utf8'));
    const threads = new Set(entries.filter(entry => entry.depth > 0).map(entry => entry.root)).size;
    console.log(`${file}: ${entries.length} entries, ${threads} threads, ${ignored} ignored, device ${device ?? 'unknown'}`);
  } catch (error) {
    if (!(error instanceof JournalError)) throw error;
    console.error(`${file}: ${error.message}`);
    process.exitCode = 1;
  }
}
