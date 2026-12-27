import { run } from './commands/run.mjs';
import { stdin as checkStdin } from './commands/stdin.mjs';
import { watch } from './commands/watch.mjs';
import { parseOptions } from './options.mjs';
import { USAGE, UsageError } from './usage.mjs';

const COMMANDS = { run, watch };

export async function main(argv, io) {
  try {
    const { options, paths, stdin, help } = parseOptions(argv);
    if (help) { io.stdout.write(USAGE); return 0; }
    if (stdin) {
      if (paths.length) throw new UsageError('--stdin takes no paths');
      return await checkStdin(options, io);
    }
    const [name, ...rest] = paths;
    if (!name) throw new UsageError('say run, watch or --stdin');
    if (!Object.hasOwn(COMMANDS, name)) throw new UsageError(`unknown command ${name}`);
    return await COMMANDS[name](rest.length ? rest : ['.'], options, io);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    io.stderr.write(`linklint: ${error.message}\ntry linklint --help\n`);
    return 2;
  }
}
