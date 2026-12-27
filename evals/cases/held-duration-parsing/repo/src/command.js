import { spawn } from 'node:child_process';
import { systemClock } from './clock.js';

export async function runCommand([program, ...args], { timeoutMs = 0, signal } = {}) {
  const done = new AbortController();
  const child = spawn(program, args, { stdio: 'inherit', signal });
  let timedOut = false;
  if (timeoutMs) {
    systemClock.sleep(timeoutMs, done.signal).then(() => {
      timedOut = true;
      child.kill();
    }, () => {});
  }
  try {
    return await new Promise(resolve => {
      child.once('error', error => resolve({ ok: false, reason: error.message }));
      child.once('exit', code => resolve(code === 0
        ? { ok: true, reason: '' }
        : { ok: false, reason: timedOut ? 'timed out' : `exit code ${code}` }));
    });
  } finally {
    done.abort();
  }
}
