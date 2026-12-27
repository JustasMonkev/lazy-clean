import { isDay } from './dates.js';
import { isEmpty } from './util.js';

const REPORTS = ['sales', 'refunds', 'purchases'];
const VALUE_OPTIONS = ['from', 'to', 'depot', 'limit', 'against'];

export class UsageError extends Error {}

export function parseArguments(argv) {
  const options = { csv: false };
  const positionals = [];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith('--')) {
      positionals.push(argument);
      continue;
    }
    const equals = argument.indexOf('=');
    const name = equals === -1 ? argument.slice(2) : argument.slice(2, equals);
    if (name === 'csv') {
      options.csv = true;
      continue;
    }
    if (!VALUE_OPTIONS.includes(name)) throw new UsageError(`unknown option --${name}`);
    let value = argument.slice(equals + 1);
    if (equals === -1) {
      index += 1;
      value = argv[index];
    }
    if (isEmpty(value)) throw new UsageError(`--${name} needs a value`);
    options[name] = value;
  }
  const [report, file, ...others] = positionals;
  if (!REPORTS.includes(report)) throw new UsageError(`unknown report "${report ?? ''}", use ${REPORTS.join(', ')}`);
  if (!file || others.length) throw new UsageError('give exactly one file');
  for (const name of ['from', 'to']) {
    if (options[name] !== undefined && !isDay(options[name])) throw new UsageError(`--${name} is not a day: ${options[name]}`);
  }
  if (options.limit !== undefined) {
    if (!/^\d+$/.test(options.limit)) throw new UsageError(`--limit is not a number: ${options.limit}`);
    options.limit = Number(options.limit);
  }
  return { report, file, options };
}
