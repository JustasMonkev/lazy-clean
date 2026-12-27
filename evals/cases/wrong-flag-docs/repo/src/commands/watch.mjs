import { setTimeout as sleep } from 'node:timers/promises';
import { changedSince, takeSnapshot } from '../snapshot.mjs';
import { checkInWorker } from '../worker.mjs';
import { run } from './run.mjs';

const POLL_MS = 250;

export async function watch(paths, options, io, { first = run, recheck = checkInWorker, snapshot = takeSnapshot, wait = () => sleep(POLL_MS), signal, cwd = process.cwd() } = {}) {
  let before = snapshot(paths, { cwd, ext: options.ext });
  await first(paths, options, io);
  io.stderr.write('watching for changes, ctrl-c to stop\n');
  while (!signal?.aborted) {
    await wait();
    const after = snapshot(paths, { cwd, ext: options.ext });
    const files = changedSince(before, after);
    before = after;
    if (files.length) await recheck(files, options, io, cwd);
  }
  return 0;
}
