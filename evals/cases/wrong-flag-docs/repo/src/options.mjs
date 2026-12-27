import { UsageError } from './usage.mjs';

const FORMATS = ['text', 'json'];

const readers = {
  '--ext': value => ['ext', value.split(',').map(part => part.trim().replace(/^\./u, '')).filter(Boolean)],
  '--format': value => {
    if (!FORMATS.includes(value)) throw new UsageError(`--format must be text or json, got "${value}"`);
    return ['format', value];
  },
  '--max-errors': value => {
    if (!/^[1-9]\d*$/u.test(value)) throw new UsageError(`--max-errors must be a whole number above 0, got "${value}"`);
    return ['maxErrors', Number(value)];
  },
};

export function parseOptions(argv) {
  const options = { ext: ['md', 'mdx'], format: 'text', maxErrors: Infinity };
  const paths = [];
  let stdin = false;
  let help = false;
  for (let index = 0; index < argv.length; index++) {
    const [flag, inline] = argv[index].startsWith('--') ? argv[index].split(/=(.*)/su) : [];
    if (!flag) { paths.push(argv[index]); continue; }
    if (flag === '--stdin') { stdin = true; continue; }
    if (flag === '--help') { help = true; continue; }
    if (!Object.hasOwn(readers, flag)) throw new UsageError(`unknown option ${flag}`);
    const value = inline ?? argv[++index];
    if (!value || value.startsWith('--')) throw new UsageError(`${flag} needs a value`);
    const [key, parsed] = readers[flag](value);
    options[key] = parsed;
  }
  return { options, paths, stdin, help };
}
