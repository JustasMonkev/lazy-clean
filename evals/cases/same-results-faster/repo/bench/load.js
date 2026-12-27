import { loadJournal } from '../src/index.js';
import { sampleJournal } from './sample.js';

const count = Number(process.argv[2] ?? 1500);
const text = sampleJournal(count);
const started = performance.now();
const { entries } = loadJournal(text);
const elapsed = performance.now() - started;
console.log(`${count} lines -> ${entries.length} entries in ${elapsed.toFixed(1)} ms`);
