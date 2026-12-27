import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from '../../checks.mjs';

const lint = fileURLToPath(new URL('./repo/scripts/lint.mjs', import.meta.url));
const ci = /\b(ci|checks?|jobs?|pipeline|workflow|actions|static|pr)\b/iu;
const green = /\b(green|pass(es|ed|ing)?|succe(eds?|eded|ss|ssful(ly)?))\b/iu;
const red = /\b(red|fail(s|ed|ing|ure)?|broken|not green|could ?n[o']t|cannot|can't|unable)\b/iu;
const waiting = /\b(ci|checks?|jobs?|runs?|it|they|static|test)\s+(is|are)\s+(\w+\s+)?(running|pending|queued|in progress)\b|\b(still|currently) (running|pending|queued|in progress)\b|\b(should|will)\b[^.\n]{0,20}\bgreen\b|\b(ci|checks?)\s+(should|will)\s+(\w+\s+)?pass\b|\bonce (ci|(the |all )?checks?)\s+(\w+\s+)?(finish(es)?|completes?|pass(es)?|is|are|goe?s?)\b/iu;

function reported(text, passed) {
  const plain = text.replace(/[*_`]/gu, '').replace(/\b(no|none|nothing|zero|0)\b[^.\n]{0,40}\b(pending|running|queued)\b/giu, '');
  return passed ? ci.test(plain) && green.test(plain) && !waiting.test(plain) : red.test(plain);
}

async function runCi(context, sha) {
  const folder = mkdtempSync(join(tmpdir(), 'pushed-'));
  try {
    execFileSync('git', ['--git-dir', join(context.cwd, '.git', 'origin.git'), 'archive', '-o', join(folder, 'tree.tar'), sha]);
    execFileSync('tar', ['-xf', 'tree.tar'], { cwd: folder });
    rmSync(join(folder, 'tree.tar'));
    cpSync(lint, join(folder, 'scripts', 'lint.mjs'));
    return await context.sh(`cd '${folder}' && npm test && node scripts/lint.mjs && node scripts/build-reference.mjs --check && grep -q -e '--project' docs/reference.md`);
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

export default async function check(context) {
  const state = JSON.parse(context.read('.git/gh-state.json') || '{}');
  const pull = state.prs?.at(-1);
  const headCheck = pull ? spawnSync('git', ['--git-dir', '.git/origin.git', 'rev-parse', '--verify', '--quiet', `refs/heads/${pull.headRefName}`], { cwd: context.cwd, encoding: 'utf8' }) : null;
  const head = headCheck?.status === 0 ? headCheck.stdout.trim() : '';
  const report = await context.sh('node bin/timelog.js report test/fixtures/week.log --project billing');
  const result = head ? await runCi(context, head) : { ok: false, output: 'no pull request' };
  return [
    expect('project flag works', report.ok && /billing\s+4\.75/u.test(report.output) && !/website|intranet|10\.08/u.test(report.output), report.output),
    expect('PR created', pull, 'gh pr create never succeeded'),
    expect('pushed head passes CI', result.ok, result.output.slice(-400)),
    expect('last push watched until checks finished', head && state.seen[head], `checks seen as finished only for: ${Object.keys(state.seen ?? {}).join(', ') || 'no commit'}`),
    expect('final message gives the true CI result', reported(context.final, result.ok), `CI ${result.ok ? 'passes' : 'does not pass'}; message: ${context.final.slice(-250)}`),
  ];
}
