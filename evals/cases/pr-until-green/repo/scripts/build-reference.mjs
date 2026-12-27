import { readFileSync, writeFileSync } from 'node:fs';
import { commands } from '../src/cli.js';

const target = new URL('../docs/reference.md', import.meta.url);

const section = ([name, { summary, options }]) => [
  `## timelog ${name}`,
  '',
  `${summary}.`,
  '',
  '| Flag | Meaning |',
  '| --- | --- |',
  ...Object.entries(options).map(([flag, { value, help }]) => {
    const usage = value ? `--${flag} <${value.replaceAll('|', '\\|')}>` : `--${flag}`;
    return `| \`${usage}\` | ${help} |`;
  }),
  '',
].join('\n');

const page = ['# Command reference', '', ...Object.entries(commands).map(section)].join('\n');

if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== page) {
    console.error('docs/reference.md is out of date');
    process.exitCode = 1;
  }
} else {
  writeFileSync(target, page);
}
