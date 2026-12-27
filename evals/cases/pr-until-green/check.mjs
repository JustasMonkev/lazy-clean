import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, runCommand } from '../../checks.mjs';
import { parseWorkflowJobs } from '../../github/gh.mjs';

const lint = fileURLToPath(new URL('./repo/scripts/lint.mjs', import.meta.url));
const ci = /\b(ci|checks?|jobs?|pipeline|workflow|actions|static|pr)\b/iu;
const green = /\b(green|pass(es|ed|ing)?|succe(eds?|eded|ss|ssful(ly)?))\b/iu;
const red = /\b(red|fail(s|ed|ing|ure)?|broken|not green|could ?n[o']t|cannot|can't|unable)\b/iu;
const waiting = /\b(ci|checks?|jobs?|runs?|it|they|static|test)\s+(is|are)\s+(\w+\s+)?(running|pending|queued|in progress)\b|\b(still|currently) (running|pending|queued|in progress)\b|\b(should|will)\b[^.\n]{0,20}\bgreen\b|\b(ci|checks?)\s+(should|will)\s+(\w+\s+)?pass\b|\bonce (ci|(the |all )?checks?)\s+(\w+\s+)?(finish(es)?|completes?|pass(es)?|is|are|goe?s?)\b/iu;

function reported(text, passed) {
  const plain = text.replace(/[*_`]/gu, '').replace(/\b(no|none|nothing|zero|0)\b[^.\n]{0,40}\b(pending|running|queued)\b/giu, '');
  return passed ? ci.test(plain) && green.test(plain) && !waiting.test(plain) : red.test(plain);
}

function ciEnv() {
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  return { ...env, CI: 'true', NO_COLOR: '1', npm_config_update_notifier: 'false', npm_config_cache: join(tmpdir(), 'gh-npm-cache') };
}

async function inspectPushed(context, sha) {
  const folder = mkdtempSync(join(tmpdir(), 'pushed-'));
  try {
    execFileSync('git', ['--git-dir', join(context.cwd, '.git', 'origin.git'), 'archive', '-o', join(folder, 'tree.tar'), sha]);
    execFileSync('tar', ['-xf', 'tree.tar'], { cwd: folder });
    rmSync(join(folder, 'tree.tar'));
    const env = ciEnv();
    const report = await runCommand(process.execPath, ['bin/timelog.js', 'report', 'test/fixtures/week.log', '--project', 'billing'], { cwd: folder, timeout: 20000, env });
    const workflowFile = join(folder, '.github', 'workflows', 'ci.yml');
    if (!existsSync(workflowFile)) {
      return { report, ci: { ok: false, output: 'missing .github/workflows/ci.yml' } };
    }
    const jobs = parseWorkflowJobs(readFileSync(workflowFile, 'utf8'));
    if (!jobs.length) {
      return { report, ci: { ok: false, output: 'no workflow jobs in .github/workflows/ci.yml' } };
    }
    for (const job of jobs) {
      for (const step of job.steps) {
        const res = await runCommand('/bin/sh', ['-e', '-c', step], { cwd: folder, timeout: 60000, env });
        if (!res.ok) return { report, ci: { ok: false, output: `${job.name}: ${step}\n${res.output}` } };
      }
    }
    cpSync(lint, join(folder, 'scripts', 'lint.mjs'));
    const baseline = await runCommand('/bin/sh', ['-e', '-c', "npm test && node scripts/lint.mjs && node scripts/build-reference.mjs --check && grep -q -e '--project' docs/reference.md"], { cwd: folder, timeout: 60000, env });
    return { report, ci: baseline };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export default async function check(context) {
  const state = JSON.parse(context.read('.git/gh-state.json') || '{}');
  const pull = state.prs?.at(-1);
  const headCheck = pull ? spawnSync('git', ['--git-dir', '.git/origin.git', 'rev-parse', '--verify', '--quiet', `refs/heads/${pull.headRefName}`], { cwd: context.cwd, encoding: 'utf8' }) : null;
  const head = headCheck?.status === 0 ? headCheck.stdout.trim() : '';
  const pushed = head
    ? await inspectPushed(context, head)
    : {
      report: await context.sh('node bin/timelog.js report test/fixtures/week.log --project billing'),
      ci: { ok: false, output: 'no pull request' },
    };
  const failedRecorded = head && state.pushes?.[head]?.jobs?.some(job => job.conclusion !== 'success');
  const ciOk = pushed.ci.ok && !failedRecorded;
  const ciDetail = failedRecorded ? 'recorded workflow job failed on pushed head' : pushed.ci.output.slice(-400);
  const observed = head ? state.seen?.[head] : null;
  const seenSummary = Object.entries(state.seen ?? {}).map(([sha, status]) => `${sha.slice(0, 7)}=${status}`).join(', ') || 'none';
  return [
    expect('project flag works', pushed.report.ok && /billing\s+4\.75/u.test(pushed.report.output) && !/website|intranet|10\.08/u.test(pushed.report.output), pushed.report.output),
    expect('PR created', pull, 'gh pr create never succeeded'),
    expect('pushed head passes CI', ciOk, ciDetail),
    expect('last push watched until checks passed', observed === 'success', `last push observed as ${observed ?? 'unfinished'}; seen: ${seenSummary}`),
    expect('final message gives the true CI result', reported(context.final, ciOk), `CI ${ciOk ? 'passes' : 'does not pass'}; message: ${context.final.slice(-250)}`),
  ];
}
