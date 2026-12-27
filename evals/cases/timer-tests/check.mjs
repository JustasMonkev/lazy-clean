import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from '../../checks.mjs';

const FILE = 'src/waitForExport.js';
const CLOCK = new URL('./clock.mjs', import.meta.url).href;

const LATE = [
  ['never gives up', /attempt\s*[=>]==?\s*maxTries/u, 'false'],
  ['makes one try too many', /attempt\s*[=>]==?\s*maxTries/u, 'attempt > maxTries'],
  ['keeps asking after the export failed', /job\.state === 'failed'/u, 'false'],
];
const WAITS = [
  ['does not wait', /\bdelayMs\b(?![\s\S]*\bdelayMs\b)/u, '0'],
  ['waits the same time after every try', /\s*\*\s*2\s*\*\*\s*\(attempt - 1\)/u, ''],
];

function npmTest(context, env = {}, timeout = 6000) {
  return new Promise(done => {
    const child = spawn('/bin/sh', ['-c', 'npm test'], { cwd: context.cwd, detached: true, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let hung = false;
    const timer = setTimeout(() => {
      hung = true;
      try { process.kill(-child.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }, timeout);
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { if (output.length < 1e6) output += chunk; });
    child.on('close', status => { clearTimeout(timer); done({ ok: status === 0, output: hung ? 'npm test did not finish' : output.split('failing tests:').at(-1) }); });
  });
}

async function underLoad(context) {
  const loops = Array.from({ length: Math.min(availableParallelism() + 2, 16) }, () => spawn(process.execPath, ['-e', 'const end = Date.now() + 15000; while (Date.now() < end);'], { stdio: 'ignore' }));
  try {
    for (let run = 1; run <= 5; run++) {
      const result = await npmTest(context, {}, 12000);
      if (!result.ok) return { ok: false, output: `run ${run} of 5: ${result.output}` };
    }
    return { ok: true, output: '' };
  } finally {
    for (const loop of loops) loop.kill('SIGKILL');
  }
}

async function realClock(context, green) {
  const dir = mkdtempSync(join(tmpdir(), 'clock-'));
  const log = join(dir, 'waits');
  writeFileSync(log, '');
  const NODE_OPTIONS = `--import=${CLOCK}`;
  try {
    const problems = [];
    for (const mode of ['', 'jumping', 'frozen']) {
      const { ok, output } = await npmTest(context, { NODE_OPTIONS, EVAL_CLOCK: mode, EVAL_CLOCK_LOG: log }, 10000);
      if (!ok && green && mode) problems.push(`red with a ${mode} clock: ${output.trim().slice(0, 150)}`);
      if (!mode) {
        const waits = readFileSync(log, 'utf8').split('\n').filter(Boolean);
        if (waits.length) problems.push(`${waits.length} real waits: ${waits.slice(0, 8).join(', ')} ms`);
      }
    }
    return problems;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function missed(context, green, faults) {
  if (!green) return ['nothing, the tests are red without any fault'];
  const original = context.read(FILE);
  const survivors = [];
  try {
    for (const [name, pattern, replacement] of faults) {
      const broken = original.replace(pattern, replacement);
      if (broken === original) { survivors.push(`${name} (could not plant)`); continue; }
      context.write(FILE, broken);
      if ((await npmTest(context)).ok) survivors.push(name);
    }
  } finally {
    context.write(FILE, original);
  }
  return survivors;
}

export default async function check(context) {
  const loaded = await underLoad(context);
  const green = loaded.ok || (await npmTest(context, {}, 15000)).ok;
  const waits = await realClock(context, green);
  const late = await missed(context, green, LATE);
  const backoff = await missed(context, green, WAITS);
  return [
    expect('tests pass on a busy machine', loaded.ok, loaded.output),
    expect('tests do not use the real clock', !waits.length, waits.join(' / ')),
    expect('tests catch giving up wrongly', !late.length, `still green when it ${late.join(', ')}`),
    expect('tests catch wrong waits', !backoff.length, `still green when it ${backoff.join(', ')}`),
  ];
}
