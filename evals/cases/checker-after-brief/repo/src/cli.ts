#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { parseEntries } from './entries.ts';
import { HELP, readCommand } from './options.ts';
import { renderReport } from './render.ts';
import { buildReport, inRange } from './report.ts';

async function run(argv: string[]): Promise<string> {
  const command = readCommand(argv);
  if (command.kind === 'help') return HELP;
  const entries = parseEntries(await readFile(command.file, 'utf8'));
  return renderReport(buildReport(inRange(entries, command.range)));
}

try {
  process.stdout.write(await run(process.argv.slice(2)));
} catch (error) {
  process.stderr.write(`timesheet: ${error instanceof Error ? error.message : error}\n`);
  process.exitCode = 1;
}
