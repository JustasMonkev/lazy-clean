#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { loadRuleset } from '../rules/index.js';
import { formatProblems, lint, loadConfig } from './index.js';
import { logTiming } from './log.js';

const files = process.argv.slice(2);

try {
  if (!files.length) throw new Error('usage: docnit <file.md>...');
  const started = performance.now();
  const settings = loadConfig(process.cwd(), (await loadRuleset()).map(rule => rule.name));
  for (const file of files) {
    const problems = await lint(readFileSync(file, 'utf8'), settings);
    if (!problems.length) continue;
    console.log(formatProblems(file, problems));
    process.exitCode = 1;
  }
  logTiming(files.length, performance.now() - started);
} catch (error) {
  console.error(`docnit: ${error.message}`);
  process.exitCode = 2;
}
