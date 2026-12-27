import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isDay } from './dates.js';
import { inRange, parseLog } from './entries.js';
import { toCsv } from './export.js';
import { formatEntries, formatReport, summarise } from './report.js';

const from = {
  type: 'string',
  value: 'day',
  help: 'First day to include, as YYYY-MM-DD',
};

const to = {
  type: 'string',
  value: 'day',
  help: 'Last day to include, as YYYY-MM-DD',
};

export const commands = {
  report: {
    summary: 'Show the hours spent on each project',
    options: {
      from,
      to,
      sort: {
        type: 'string',
        value: 'hours|name',
        help: 'Order of the rows, largest first by default',
      },
      json: {
        type: 'boolean',
        help: 'Print JSON instead of a table',
      },
    },
  },
  list: {
    summary: 'Show the entries one by one',
    options: {
      from,
      to,
      limit: {
        type: 'string',
        value: 'count',
        help: 'Show only the most recent entries',
      },
    },
  },
  export: {
    summary: 'Write the entries as CSV',
    options: {
      from,
      to,
      out: {
        type: 'string',
        value: 'file',
        help: 'File to write, standard output when left out',
      },
    },
  },
};

class UsageError extends Error {}

function parseOptions(name, args) {
  const { options } = commands[name];
  const config = Object.fromEntries(
    Object.entries(options).map(([key, { type }]) => [key, { type }]),
  );
  try {
    return parseArgs({ args, options: config, allowPositionals: true });
  } catch (error) {
    throw new UsageError(error.message);
  }
}

function readEntries(file, { from: first, to: last }) {
  for (const day of [first, last]) {
    if (day !== undefined && !isDay(day)) throw new UsageError(`Not a day: ${day}`);
  }
  return inRange(parseLog(readFileSync(file, 'utf8')), first, last);
}

const handlers = {
  report(entries, { sort = 'hours', json }) {
    if (!['hours', 'name'].includes(sort)) throw new UsageError(`Cannot sort by ${sort}`);
    const summary = summarise(entries, sort);
    return json ? JSON.stringify(summary, null, 2) : formatReport(summary);
  },
  list(entries, { limit = String(entries.length) }) {
    if (!/^\d+$/.test(limit)) throw new UsageError(`Not a count: ${limit}`);
    return formatEntries(entries.slice(Math.max(0, entries.length - Number(limit))));
  },
  export(entries, { out }) {
    if (out === undefined) return toCsv(entries);
    writeFileSync(out, `${toCsv(entries)}\n`);
    return `Wrote ${entries.length} entries to ${out}`;
  },
};

const usage = () => ['Usage: timelog <command> <file> [options]', '']
  .concat(Object.entries(commands).map(([name, { summary }]) => `  ${name.padEnd(8)}${summary}`))
  .join('\n');

export function run([name, ...args], { out, err }) {
  try {
    if (!Object.hasOwn(commands, name ?? '')) throw new UsageError(usage());
    const { values, positionals } = parseOptions(name, args);
    if (positionals.length !== 1) throw new UsageError(usage());
    out(handlers[name](readEntries(positionals[0], values), values));
    return 0;
  } catch (error) {
    if (!(error instanceof UsageError) && error.code !== 'ENOENT') throw error;
    err(error.message);
    return error instanceof UsageError ? 2 : 1;
  }
}
