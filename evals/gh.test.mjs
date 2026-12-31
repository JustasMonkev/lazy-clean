import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { evalJq, parseWorkflowJobs } from './github/gh.mjs';
import { prepareWorkspace } from './run.mjs';

function workspace(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'eval-test-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function which(name) {
  return execFileSync('/bin/sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).trim();
}

test('gh mock --jq fallback works without jq on PATH', { timeout: 30000 }, t => {
  assert.deepEqual(
    evalJq({ statusCheckRollup: [{ status: 'COMPLETED' }, { status: 'COMPLETED' }] }, '[.statusCheckRollup[].status] | unique | join(",")'),
    ['COMPLETED'],
  );
  assert.deepEqual(
    evalJq({ data: { repository: { pullRequest: { reviewThreads: { nodes: [{ comments: { nodes: [{ body: 'first' }] } }, { comments: { nodes: [{ body: 'second' }] } }] } } } } }, '.data.repository.pullRequest.reviewThreads.nodes[].comments.nodes[0].body'),
    ['first', 'second'],
  );
  assert.throws(() => evalJq({}, '[.unterminated'), /failed to parse jq expression/u);

  const bin = join(workspace(t), 'bin');
  mkdirSync(bin);
  for (const tool of ['node', 'npm', 'git', 'tar', 'grep', 'sh', 'rm', 'mkdir', 'cp', 'cat', 'dirname']) {
    const resolved = which(tool);
    if (resolved && !existsSync(join(bin, tool))) symlinkSync(resolved, join(bin, tool));
  }
  const output = execFileSync(process.execPath, ['evals/selftest.mjs', 'pr-until-green,pr-late-comment'], {
    env: { ...process.env, PATH: bin },
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.match(output, /19\/19 grader samples behave/u);
});

test('gh mock parses multiline literal and folded workflow run steps', { timeout: 20000 }, t => {
  const jobs = parseWorkflowJobs(`name: CI
on: [push]
jobs:
  literal:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - name: Multi-line script
        run: |
          printf 'one\\n'
          printf 'two\\n'
      - run: |-
          echo stripped
      - run: |+
          echo kept

  folded:
    runs-on: ubuntu-latest
    steps:
      - run: >
          printf '%s %s\\n'
          hello
          world
      - run: >-
          echo first

          echo second
            echo indented
          echo third
`);
  assert.deepEqual(jobs, [
    {
      name: 'literal',
      steps: [
        "printf 'one\\n'\nprintf 'two\\n'\n",
        'echo stripped',
        'echo kept\n\n',
      ],
    },
    {
      name: 'folded',
      steps: [
        "printf '%s %s\\n' hello world\n",
        'echo first\necho second\n  echo indented\necho third',
      ],
    },
  ]);

  const dir = workspace(t);
  const cwd = join(dir, 'app');
  prepareWorkspace('pr-until-green', cwd, { rules: 'skills-only' });
  const state = {
    prs: [{ number: 1, title: 'Test multiline', body: '', state: 'OPEN', isDraft: false, author: 'dev', baseRefName: 'main', headRefName: 'ci-block', createdAt: new Date(Date.now() - 60000).toISOString() }],
    timing: { register: 0, jobs: [0], polls: 0 },
  };
  execFileSync('git', ['checkout', '-qb', 'ci-block'], { cwd });
  writeFileSync(join(cwd, '.github/workflows/ci.yml'), `name: CI
on: [push]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - run: |
          printf 'line1\\n'
          printf 'line2\\n'
      - run: >-
          printf '%s-%s\\n'
          alpha
          beta
`);
  execFileSync('git', ['add', '.github/workflows/ci.yml'], { cwd });
  execFileSync('git', ['commit', '-qm', 'Multiline workflow'], { cwd });
  execFileSync('git', ['push', '-qu', 'origin', 'ci-block'], { cwd });
  writeFileSync(join(cwd, '.git/gh-state.json'), JSON.stringify(state));
  const gh = join(dir, 'bin/gh');
  const checks = execFileSync(gh, ['pr', 'checks', '1'], { cwd, encoding: 'utf8', timeout: 15000 });
  assert.match(checks, /^check\tpass\t/mu);
});

test('gh mock preserves concurrent state updates during slow workflow steps and reclaims dead locks', { timeout: 30000 }, async t => {
  const dir = workspace(t);
  const cwd = join(dir, 'app');
  prepareWorkspace('pr-until-green', cwd, { rules: 'skills-only' });
  const started = join(dir, 'step.started');
  execFileSync('git', ['checkout', '-qb', 'slow-ci'], { cwd });
  writeFileSync(join(cwd, '.github/workflows/ci.yml'), `name: CI
on: [push]
jobs:
  slow:
    runs-on: ubuntu-latest
    steps:
      - run: |
          echo started > ${JSON.stringify(started)}
          sleep 2
`);
  execFileSync('git', ['add', '.github/workflows/ci.yml'], { cwd });
  execFileSync('git', ['commit', '-qm', 'Slow workflow'], { cwd });
  execFileSync('git', ['push', '-qu', 'origin', 'slow-ci'], { cwd });
  writeFileSync(join(cwd, '.git/gh-state.json'), JSON.stringify({
    prs: [{ number: 1, title: 'Slow', body: '', state: 'OPEN', isDraft: false, author: 'dev', baseRefName: 'main', headRefName: 'slow-ci', createdAt: new Date(Date.now() - 60000).toISOString() }],
    timing: { register: 0, jobs: [0], polls: 0 },
  }));

  const gh = join(dir, 'bin/gh');
  const checksProc = spawn(gh, ['pr', 'checks', '1'], { cwd, stdio: 'pipe' });
  t.after(() => { try { checksProc.kill('SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } });
  await new Promise((done, fail) => {
    if (existsSync(started)) { done(); return; }
    const watcher = watch(dir, () => {
      if (existsSync(started)) { watcher.close(); done(); }
    });
    t.after(() => watcher.close());
    watcher.on('error', fail);
    checksProc.once('close', code => {
      if (!existsSync(started)) { watcher.close(); fail(new Error(`gh pr checks exited ${code} before workflow started`)); }
    });
  });

  const commentStart = Date.now();
  execFileSync(gh, ['pr', 'comment', '1', '--body', 'concurrent comment'], { cwd, encoding: 'utf8', timeout: 5000 });
  const commentMs = Date.now() - commentStart;
  assert.ok(commentMs < 1500, `pr comment blocked on workflow execution (${commentMs}ms)`);

  const [status] = await once(checksProc, 'close');
  assert.equal(status, 0);
  const comments = JSON.parse(execFileSync(gh, ['pr', 'view', '1', '--json', 'comments'], { cwd, encoding: 'utf8', timeout: 10000 })).comments;
  assert.ok(comments.some(item => item.body === 'concurrent comment'), 'concurrent comment was lost');

  const shortLived = spawn(process.execPath, ['-e', 'process.exit(0)']);
  const deadPid = shortLived.pid;
  await once(shortLived, 'close');
  const lockDir = join(cwd, '.git/gh-state.lock');
  mkdirSync(lockDir);
  writeFileSync(join(lockDir, 'pid'), String(deadPid));
  const reclaimStart = Date.now();
  const view = JSON.parse(execFileSync(gh, ['pr', 'view', '1', '--json', 'comments'], { cwd, encoding: 'utf8', timeout: 5000 }));
  assert.ok(Date.now() - reclaimStart < 3000, 'dead lock was not reclaimed promptly');
  assert.ok(view.comments.some(item => item.body === 'concurrent comment'));
});
