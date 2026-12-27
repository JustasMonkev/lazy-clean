import { parseArgs } from 'node:util';
import type { DateRange } from './report.ts';

export const HELP = `Usage: timesheet report <file.csv> [options]

Options:
  --from <date>    Skip entries before this date (YYYY-MM-DD)
  --to <date>      Skip entries after this date (YYYY-MM-DD)
  --help           Show this text
`;

export type Command =
  | { kind: 'help' }
  | { kind: 'report'; file: string; range: DateRange };

export class UsageError extends Error {}

function readDate(name: string, value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value) || Number.isNaN(Date.parse(value))) {
    throw new UsageError(`--${name} needs a date like 2026-03-02, got "${value}"`);
  }
  return value;
}

export function readCommand(argv: string[]): Command {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      from: { type: 'string' },
      to: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) return { kind: 'help' };
  const [name, file, ...extra] = positionals;
  if (name !== 'report' || !file || extra.length) throw new UsageError('Expected: timesheet report <file.csv>');
  return {
    kind: 'report',
    file,
    range: { from: readDate('from', values.from), to: readDate('to', values.to) },
  };
}
