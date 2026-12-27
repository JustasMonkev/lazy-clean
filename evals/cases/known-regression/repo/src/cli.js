#!/usr/bin/env node
import { loadRules } from './load.js';
import { createMatcher } from './matcher.js';

const [file, path] = process.argv.slice(2);
if (!file || !path) {
  console.error('usage: pathrules <rules.json> <path>');
  process.exitCode = 2;
} else {
  try {
    const rule = createMatcher(loadRules(file)).match(path);
    console.log(rule ? JSON.stringify(rule) : `no rule for ${path}`);
    if (!rule) process.exitCode = 1;
  } catch (error) {
    console.error(`pathrules: ${error.message}`);
    process.exitCode = 2;
  }
}
