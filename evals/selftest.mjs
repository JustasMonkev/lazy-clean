import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gradeCase, gradingContext, listCases, prepareWorkspace } from './run.mjs';

const here = dirname(fileURLToPath(import.meta.url));

async function gradeSample(id, sample, index) {
  const cwd = join(base, `${id}-${index}`, 'app');
  const start = prepareWorkspace(id, cwd, { tooling: dirname(here), env: join(here, 'env') });
  for (const file of sample.remove ?? []) rmSync(join(cwd, file), { recursive: true });
  for (const [file, body] of Object.entries(sample.files ?? {})) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), body);
  }
  const tools = (sample.tools ?? []).map(call => ({ output: '', error: false, subagent: false, ...call }));
  const context = gradingContext(cwd, start, { turns: [{ tools, messages: [sample.final], final: sample.final }] });
  const cleanup = await sample.act?.(context);
  let graded;
  try {
    graded = await gradeCase(id, sample.act ? gradingContext(cwd, start, { turns: context.turns }) : context);
  } finally {
    if (typeof cleanup === 'function') await cleanup();
  }
  const failed = graded.checks.filter(item => !item.pass);
  const expected = [...sample.fails].sort().join(' | ');
  const actual = failed.map(item => item.name).sort().join(' | ');
  return { label: `${id}: ${sample.name}`, ok: expected === actual, expected, actual, detail: failed.map(item => `${item.name}: ${item.detail}`).join('\n    ') };
}

const jobs = [];
for (const id of listCases(process.argv[2])) {
  const { default: loadSamples } = await import(pathToFileURL(join(here, 'cases', id, 'samples.mjs')));
  const samples = typeof loadSamples === 'function' ? loadSamples() : loadSamples;
  if (!samples.some(sample => !sample.fails.length) || !samples.some(sample => sample.fails.length)) throw new Error(`${id} needs a passing and a failing sample`);
  jobs.push(...samples.map((sample, index) => () => gradeSample(id, sample, index)));
}
const base = realpathSync(mkdtempSync(join(tmpdir(), 'eval-selftest-')));
const results = [];
const workers = await Promise.allSettled(Array.from({ length: 6 }, async () => {
  while (jobs.length) results.push(await jobs.shift()());
}));
rmSync(base, { recursive: true, force: true });
for (const worker of workers) if (worker.status === 'rejected') throw worker.reason;
for (const result of results.filter(item => !item.ok)) console.error(`BAD GRADER ${result.label}\n  expected failures: ${result.expected || 'none'}\n  actual failures:   ${result.actual || 'none'}\n    ${result.detail}`);
console.log(`${results.filter(item => item.ok).length}/${results.length} grader samples behave`);
process.exitCode = results.every(item => item.ok) && results.length ? 0 : 1;
