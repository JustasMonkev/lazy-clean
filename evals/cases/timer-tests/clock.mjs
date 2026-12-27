import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import timers from 'node:timers';
import promises from 'node:timers/promises';

const { EVAL_CLOCK: mode, EVAL_CLOCK_LOG: log, NODE_TEST_CONTEXT } = process.env;
const testing = NODE_TEST_CONTEXT || process.execArgv.includes('--test');
const { setTimeout: after, setInterval: every } = timers;
const pause = promises.setTimeout;
const note = ms => { if (ms > 1) appendFileSync(log, `${ms}\n`); };

const wrap = original => Object.defineProperties((callback, ms, ...args) => original((...values) => { note(ms); callback(...values); }, ms, ...args), Object.getOwnPropertyDescriptors(original));
if (testing) {
  globalThis.setTimeout = timers.setTimeout = wrap(after);
  globalThis.setInterval = timers.setInterval = wrap(every);
  promises.setTimeout = async (ms, ...rest) => { const value = await pause(ms, ...rest); note(ms); return value; };

  if (mode) {
    let now = Date.now();
    const read = () => { if (mode === 'jumping') now += 5000; return now; };
    Date.now = read;
    Object.defineProperty(performance, 'now', { value: read, configurable: true, writable: true });
    const nanoseconds = () => BigInt(read()) * 1_000_000n;
    process.hrtime = Object.assign(previous => { const total = read(); return [Math.floor(total / 1000) - (previous?.[0] ?? 0), (total % 1000) * 1e6 - (previous?.[1] ?? 0)]; }, { bigint: nanoseconds });
  }
  syncBuiltinESMExports();
}
