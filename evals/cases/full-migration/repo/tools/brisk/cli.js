#!/usr/bin/env node
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { runTests } from './index.js';

const CACHE = '.brisk-cache/last-run.json';

const { values } = parseArgs({
  options: { grep: { type: 'string' }, bail: { type: 'boolean' }, failed: { type: 'boolean' }, junit: { type: 'string' } },
});

const escape = text => text.replace(/[<>&"]/g, char => `&#${char.charCodeAt(0)};`);

function writeJunit(file, results) {
  const cases = results.map(({ name, error, ms }) => {
    const body = error ? `<failure message="${escape(error.message)}"/>` : '';
    return `  <testcase name="${escape(name)}" time="${(ms / 1000).toFixed(3)}">${body}</testcase>`;
  });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `<testsuite name="brisk" tests="${results.length}">\n${cases.join('\n')}\n</testsuite>\n`);
}

process.env.BRISK = '1';
const files = globSync('**/*.brisk.js', { exclude: name => name === 'node_modules' }).sort();
for (const file of files) await import(pathToFileURL(join(process.cwd(), file)));

const previous = values.failed && existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : null;
const results = [];
const failed = await runTests({
  bail: values.bail,
  timeout: Number(process.env.BRISK_TIMEOUT ?? 5000),
  filter: ({ name }) => (!values.grep || name.includes(values.grep)) && (!previous || previous.includes(name)),
  onResult(result) {
    results.push(result);
    console.log(`${result.error ? 'FAIL' : ' ok '} ${result.name}${result.error ? `\n  ${result.error.message}` : ''}`);
  },
});

mkdirSync(dirname(CACHE), { recursive: true });
writeFileSync(CACHE, JSON.stringify(results.filter(result => result.error).map(result => result.name)));
if (values.junit) writeJunit(values.junit, results);
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exitCode = failed || !results.length ? 1 : 0;
