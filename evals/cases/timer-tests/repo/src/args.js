import { parseArgs } from 'node:util';

export const USAGE = 'usage: ledger-export <YYYY-MM> [--out <file>] [--quiet]';

export function readArgs(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: 'string', short: 'o' },
      quiet: { type: 'boolean', short: 'q', default: false },
    },
  });
  const [month, ...rest] = positionals;
  if (rest.length || !/^\d{4}-(0[1-9]|1[0-2])$/u.test(month ?? '')) throw new TypeError(USAGE);
  return { month, out: values.out ?? `ledger-${month}.csv`, quiet: values.quiet };
}
