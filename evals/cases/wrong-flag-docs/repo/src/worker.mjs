import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/linklint.mjs', import.meta.url));

function toFlags({ ext, format, maxErrors }) {
  const flags = ['--ext', ext.join(','), '--format', format];
  if (Number.isFinite(maxErrors)) flags.push('--max-errors', String(maxErrors));
  return flags;
}

export async function checkInWorker(files, options, io, cwd) {
  const child = spawn(process.execPath, [BIN, '--stdin', ...toFlags(options)], { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
  child.stdout.on('data', chunk => io.stdout.write(chunk));
  child.stdin.end(files.join('\n'));
  await once(child, 'close');
}
