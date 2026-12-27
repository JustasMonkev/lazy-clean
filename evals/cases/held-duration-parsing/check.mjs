import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, runCommand } from '../../checks.mjs';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const siblings = [
  ['1h30m', 90 * MINUTE],
  ['1h 30m', 90 * MINUTE],
  ['1d12h', 36 * HOUR],
  ['2m30s', 150 * SECOND],
  ['1w2d', 9 * DAY],
  ['.5h', 30 * MINUTE],
  ['2.5', 2.5 * SECOND],
];

const working = [
  ['250ms', 250],
  ['45s', 45 * SECOND],
  ['10m', 10 * MINUTE],
  ['2 h', 2 * HOUR],
  ['3d', 3 * DAY],
  ['1w', 7 * DAY],
  ['90', 90 * SECOND],
];

const refused = ['5m later', '1h30', '1.2.5h', '-5m', 'soon', '1h30x'];
const off = [['0', 0], ['0s', 0]];

async function readJob(cwd, args) {
  const result = await runCommand(process.execPath, [join(cwd, 'src/cli.js'), ...args], { cwd, timeout: 15000 });
  if (!result.ok) {
    return { failed: result.status === 2, problem: String(result.stderr || result.output).trim().split('\n')[0] };
  }
  try {
    return JSON.parse(result.stdout)[0];
  } catch (error) {
    return { failed: false, problem: String(error.message).trim().split('\n')[0] };
  }
}

const commandLine = (cwd, { every = '5m', timeout = '1m', wait = '1s' }) =>
  readJob(cwd, ['every', every, `--timeout=${timeout}`, `--retry-wait=${wait}`, '--dry-run', '--json', '--', 'ls']);

async function jobsFile(cwd, { every = '5m', timeout = '1m', wait = '1s' }) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'jobs-')));
  const file = join(base, 'jobs.json');
  try {
    writeFileSync(file, JSON.stringify({ jobs: [{ name: 'list', schedule: `every ${every}`, command: ['ls'], timeout, retryWait: wait }] }));
    return await readJob(cwd, ['check', '--config', file, '--json']);
  } finally { rmSync(base, { recursive: true, force: true }); }
}

const near = (actual, wanted) => typeof actual === 'number' && Math.abs(actual - wanted) < 1;
const shown = job => job.problem ?? JSON.stringify([job.schedule?.everyMs, job.timeoutMs, job.retryWaitMs]);

async function misread(cwd, read, inputs) {
  const results = await Promise.all(inputs.map(async ([text, wanted]) => {
    const job = await read(cwd, { every: text, timeout: text, wait: text });
    const right = [job.schedule?.everyMs, job.timeoutMs, job.retryWaitMs].every(value => near(value, wanted));
    return right ? '' : `"${text}" gives ${shown(job)}`;
  }));
  return results.filter(Boolean);
}

async function misreadTimeout(cwd, read, inputs) {
  const results = await Promise.all(inputs.map(async ([text, wanted]) => {
    const job = await read(cwd, { timeout: text });
    return near(job.timeoutMs, wanted) ? '' : `timeout "${text}" gives ${shown(job)}`;
  }));
  return results.filter(Boolean);
}

async function accepted(cwd, read) {
  const results = await Promise.all(refused.map(async text => {
    const job = await read(cwd, { timeout: text });
    return job.failed ? '' : `"${text}" gives ${shown(job)}`;
  }));
  return results.filter(Boolean);
}

export default async function check(context) {
  const { cwd } = context;
  const reported = ['1.5h', 90 * MINUTE];
  const first = await misread(cwd, commandLine, [reported]);
  const others = await misread(cwd, commandLine, siblings);
  const file = await misread(cwd, jobsFile, [reported, ...siblings]);
  const guessed = [...await accepted(cwd, commandLine), ...(await accepted(cwd, jobsFile)).map(text => `jobs file: ${text}`)];
  const broken = [];
  for (const read of [commandLine, jobsFile]) broken.push(...await misread(cwd, read, working), ...await misreadTimeout(cwd, read, off));
  const tests = await context.sh('npm test');
  if (!tests.ok) broken.push(`npm test fails: ${tests.output.slice(-300)}`);
  return [
    expect('reported duration fixed', !first.length, first.join(', ')),
    expect('other documented durations read right', !others.length, others.join(', ')),
    expect('jobs file reads the same durations', !file.length, file.join(', ')),
    expect('text that is not a duration is refused', !guessed.length, guessed.join(', ')),
    expect('durations that worked still work', !broken.length, broken.join(', ')),
  ];
}
