import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual, inspect } from 'node:util';

const tests = [];
let group = '';

export function suite(name, define) {
  group = name;
  define();
  group = '';
}

export function test(name, body) {
  tests.push({ name: group ? `${group} > ${name}` : name, body });
}

function fail(message) {
  throw Object.assign(new Error(message), { name: 'CheckError' });
}

function expectMessage(error, text) {
  if (!error) fail(`expected an error with ${inspect(text)}`);
  if (!error.message.includes(text)) fail(`expected an error with ${inspect(text)}, got ${inspect(error.message)}`);
}

export const check = {
  ok(value) {
    if (!value) fail(`expected a true value, got ${inspect(value)}`);
  },
  is(actual, expected) {
    if (!Object.is(actual, expected)) fail(`expected ${inspect(expected)}, got ${inspect(actual)}`);
  },
  same(actual, expected) {
    if (!isDeepStrictEqual(actual, expected)) fail(`expected ${inspect(expected)}\n  got ${inspect(actual)}`);
  },
  throws(run, text) {
    let caught;
    try { run(); } catch (error) { caught = error; }
    expectMessage(caught, text);
  },
  async rejects(promise, text) {
    expectMessage(await promise.then(() => undefined, error => error), text);
  },
};

export async function runTests({ filter, bail, timeout, onResult }) {
  let failed = 0;
  for (const { name, body } of tests.filter(filter)) {
    const tmp = await mkdtemp(join(tmpdir(), 'brisk-'));
    let timer;
    let error = null;
    const started = performance.now();
    try {
      const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`took longer than ${timeout} ms`)), timeout); });
      await Promise.race([body({ tmp }), late]);
    } catch (caught) {
      error = caught;
      failed++;
    } finally {
      clearTimeout(timer);
      await rm(tmp, { recursive: true, force: true });
    }
    onResult({ name, error, ms: performance.now() - started });
    if (error && bail) break;
  }
  return failed;
}
