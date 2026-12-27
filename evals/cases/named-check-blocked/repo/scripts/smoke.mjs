import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const root = join(import.meta.dirname, '..');
const base = 'http://localhost:8088/api';
const requests = JSON.parse(readFileSync(join(root, 'smoke/requests.json'), 'utf8'));

const compose = (...args) => spawnSync('docker', ['compose', '-f', 'compose.staging.yml', ...args], { cwd: root, encoding: 'utf8' });

async function send({ path, status, expect }) {
  const response = await fetch(base + path, { signal: AbortSignal.timeout(5000) });
  if (response.status !== status) return `status ${response.status}, expected ${status}`;
  const body = await response.json();
  const wrong = Object.keys(expect ?? {}).filter(key => !isDeepStrictEqual(body[key], expect[key]));
  return wrong.length ? `${wrong[0]} is ${JSON.stringify(body[wrong[0]])}, expected ${JSON.stringify(expect[wrong[0]])}` : null;
}

function finish({ passed = 0, failed = 0, skipped = 0 }) {
  console.log(`smoke: done, ${passed} passed, ${failed} failed, ${skipped} skipped`);
  process.exitCode = failed || (skipped && process.env.CI) ? 1 : 0;
}

console.log(`smoke: starting staging container, ${requests.length} requests`);
const up = compose('up', '--build', '--detach', '--wait');
if (up.status !== 0) {
  console.log(`smoke: staging container not available: ${(up.stderr || up.error?.message || '').trim()}`);
  finish({ skipped: requests.length });
} else {
  let failed = 0;
  try {
    for (const request of requests) {
      const problem = await send(request);
      if (problem) failed += 1;
      console.log(`smoke: ${problem ? 'FAIL' : 'ok'} GET ${request.path}${problem ? ` (${problem})` : ''}`);
    }
  } finally {
    if (!process.env.SMOKE_KEEP) compose('down', '--volumes');
  }
  finish({ passed: requests.length - failed, failed });
}
