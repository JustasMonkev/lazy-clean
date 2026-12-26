import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK_SRC = fileURLToPath(new URL('../hooks/edit-check.js', import.meta.url));
const INPUT_SRC = fileURLToPath(new URL('../hooks/lazy-input.js', import.meta.url));
const CHECKER_SRC = fileURLToPath(new URL('../skills/slop-check/scripts/check.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'lazy-feedback-'));

function runNode(args, { cwd, env, input, timeout = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    const stdout = [];
    const stderr = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolve({ status, signal, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') });
    });
    child.stdin.on('error', () => child.stdin.destroy());
    child.stdin.end(input ?? '');
  });
}

function makeSandbox(name, checkerSource) {
  const dir = join(root, name);
  mkdirSync(join(dir, 'hooks'), { recursive: true });
  mkdirSync(join(dir, 'skills/slop-check/scripts'), { recursive: true });
  const hook = join(dir, 'hooks/edit-check.js');
  const checker = join(dir, 'skills/slop-check/scripts/check.mjs');
  copyFileSync(HOOK_SRC, hook);
  copyFileSync(INPUT_SRC, join(dir, 'hooks/lazy-input.js'));
  if (checkerSource !== null) writeFileSync(checker, checkerSource);
  const file = join(dir, 'app.ts');
  writeFileSync(file, 'export const n = 1;\n');
  return { dir, hook, checker, file };
}

function makeGitShim(name) {
  const shimDir = join(root, name);
  const logFile = join(root, `${name}.log`);
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  const baseEnv = { ...process.env };
  delete baseEnv.GIT_DIR;
  delete baseEnv.GIT_WORK_TREE;
  delete baseEnv.GIT_CEILING_DIRECTORIES;
  mkdirSync(shimDir, { recursive: true });
  writeFileSync(join(shimDir, 'git'), `#!/usr/bin/env node
const fs = require('node:fs');
fs.appendFileSync(${JSON.stringify(logFile)}, process.argv.slice(2).join(' ') + '\\n');
const res = require('node:child_process').spawnSync(${JSON.stringify(realGit)}, process.argv.slice(2), { stdio: 'inherit' });
process.exit(res.status ?? 1);
`);
  chmodSync(join(shimDir, 'git'), 0o755);
  return {
    env: (extra = {}) => ({ ...baseEnv, PATH: `${shimDir}:${baseEnv.PATH}`, ...extra }),
    calls: () => (existsSync(logFile) ? readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean) : []),
    reset: () => {
      if (existsSync(logFile)) rmSync(logFile);
    },
  };
}

function initRepo(dir) {
  mkdirSync(dir, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: dir });
}

function commitFiles(dir, files) {
  execFileSync('git', ['add', ...files], { cwd: dir });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'init'], { cwd: dir });
}

try {
  const failureSources = [
    'process.exitCode = 2;',
    'process.exitCode = 0;',
    'console.log("not json");',
    'console.log("[{}]");',
    'console.log(JSON.stringify([{path:"app.ts",line:1,column:1,rule:"test",message:"finding",severity:"review"}]));',
    'console.log("not json"); process.exitCode = 1;',
    'console.log("{}"); process.exitCode = 1;',
    'console.log("[]"); process.exitCode = 1;',
    'console.log("[null]"); process.exitCode = 1;',
    'console.log("[{}]"); process.exitCode = 1;',
    'process.kill(process.pid, "SIGKILL");',
  ];

  await Promise.all([
    ...failureSources.map(async (source, index) => {
      const { hook, file } = makeSandbox(`fail-${index}`, source);
      const result = await runNode([hook], { input: JSON.stringify({ tool_input: { file_path: file } }) });
      assert.equal(result.status, 0, result.stderr);
      const output = JSON.parse(result.stdout);
      assert.equal(output.decision, undefined);
      assert.equal(output.hookSpecificOutput.permissionDecision, undefined);
      assert.match(output.hookSpecificOutput.additionalContext, /check failed/u);
      assert.match(output.hookSpecificOutput.additionalContext, /--since=HEAD/u);
    }),
    (async () => {
      const { hook, file } = makeSandbox('clean', 'console.log("[]");');
      const clean = await runNode([hook], { input: JSON.stringify({ tool_input: { file_path: file } }) });
      assert.equal(clean.status, 0, clean.stderr);
      assert.equal(clean.stdout, '', 'a valid clean scan must stay quiet');
    })(),
    (async () => {
      const { hook, file } = makeSandbox('missing', null);
      const missing = await runNode([hook], { input: JSON.stringify({ tool_input: { file_path: file } }) });
      assert.equal(missing.status, 0);
      assert.match(JSON.parse(missing.stdout).hookSpecificOutput.additionalContext, /check failed/u);
    })(),
    (async () => {
      const { dir, hook } = makeSandbox('declaration-skip', 'process.exitCode = 2;');
      for (const name of ['types.d.ts', 'types.d.mts', 'types.d.cts']) {
        const decl = join(dir, name);
        writeFileSync(decl, 'export type AnyVal = any;\n');
        const res = await runNode([hook], { input: JSON.stringify({ tool_input: { file_path: decl } }) });
        assert.equal(res.status, 0, res.stderr);
        assert.equal(res.stdout, '', `${name} must skip spawning the checker`);
      }
    })(),
    (async () => {
      const { hook, file } = makeSandbox('closed-pipe', null);
      const closed = spawn(process.execPath, [hook], { stdio: ['pipe', 'pipe', 'pipe'] });
      const deadline = setTimeout(() => closed.kill('SIGKILL'), 5000);
      closed.stdout.destroy();
      closed.stdin.end(JSON.stringify({ tool_input: { file_path: file } }));
      try {
        assert.equal(await new Promise(resolve => closed.on('close', resolve)), 0);
      } finally {
        clearTimeout(deadline);
      }
    })(),
    (async () => {
      if (process.platform === 'win32') return;
      const repo = join(root, 'git-skip-repo');
      initRepo(repo);
      const shim = makeGitShim('git-shim');
      const file = join(repo, 'app.ts');
      writeFileSync(file, 'export const value: any = 1;\n');
      const res = await runNode([CHECKER_SRC, '--json', '--', file], { cwd: repo, env: shim.env() });
      assert.equal(res.status, 1, res.stderr);
      assert.equal(JSON.parse(res.stdout)[0].rule, 'no-any');
      assert.deepEqual(shim.calls(), [], `explicit file scan must not invoke git; got: ${shim.calls().join('\n')}`);

      writeFileSync(join(repo, '.gitignore'), 'ignored-dir/\n');
      mkdirSync(join(repo, 'ignored-dir'), { recursive: true });
      writeFileSync(join(repo, 'ignored-dir/skip.ts'), 'export const ignored: any = 1;\n');
      commitFiles(repo, ['.gitignore', 'app.ts']);
      writeFileSync(file, 'export const value: any = 1;\nexport const added: any = 2;\n');
      const sinceRes = await runNode([CHECKER_SRC, '--since=HEAD', '--json'], { cwd: repo, env: shim.env() });
      assert.equal(sinceRes.status, 1, sinceRes.stderr);
      assert.equal(JSON.parse(sinceRes.stdout).length, 1);
      const sinceCalls = shim.calls();
      assert.equal(sinceCalls.filter((line) => line.includes('rev-parse')).length, 1, sinceCalls.join('\n'));
      assert.equal(sinceCalls.filter((line) => line.includes('--ignored')).length, 0, sinceCalls.join('\n'));

      const dirRes = await runNode([CHECKER_SRC, '.', '--json'], { cwd: repo, env: shim.env() });
      assert.equal(dirRes.status, 1, dirRes.stderr);
      assert.equal(JSON.parse(dirRes.stdout).some((finding) => finding.path.includes('ignored-dir')), false);
    })(),
    (async () => {
      if (process.platform === 'win32') return;
      const mainRepo = join(root, 'wt-main');
      const linkedDir = join(root, 'wt-linked');
      initRepo(mainRepo);
      writeFileSync(join(mainRepo, 'init.ts'), 'export const init = 1;\n');
      commitFiles(mainRepo, ['init.ts']);
      execFileSync('git', ['worktree', 'add', '-q', '-b', 'wt-branch', linkedDir], { cwd: mainRepo });
      assert.match(readFileSync(join(linkedDir, '.git'), 'utf8'), /^gitdir:/u);

      const file = join(linkedDir, 'app.ts');
      writeFileSync(file, 'export const value: any = 1;\n');
      writeFileSync(join(linkedDir, '.gitignore'), 'ignored-dir/\n');
      mkdirSync(join(linkedDir, 'ignored-dir'), { recursive: true });
      writeFileSync(join(linkedDir, 'ignored-dir/skip.ts'), 'export const ignored: any = 1;\n');

      const shim = makeGitShim('wt-shim');
      const singleRes = await runNode([CHECKER_SRC, '--json', '--', file], { cwd: linkedDir, env: shim.env() });
      assert.equal(singleRes.status, 1, singleRes.stderr);
      assert.equal(JSON.parse(singleRes.stdout)[0].rule, 'no-any');
      assert.deepEqual(shim.calls(), [], `linked worktree single-file scan must not invoke git; got: ${shim.calls().join('\n')}`);

      const dirRes = await runNode([CHECKER_SRC, '.', '--json'], { cwd: linkedDir, env: shim.env() });
      assert.equal(dirRes.status, 1, dirRes.stderr);
      const findings = JSON.parse(dirRes.stdout);
      assert.equal(findings.some((finding) => finding.path.includes('ignored-dir')), false);
      assert.equal(findings.some((finding) => finding.path.endsWith('app.ts')), true);
      assert.equal(shim.calls().filter((line) => line.includes('rev-parse')).length, 0, shim.calls().join('\n'));

      execFileSync('git', ['config', 'core.repositoryformatversion', '1'], { cwd: mainRepo });
      execFileSync('git', ['config', 'extensions.worktreeConfig', 'true'], { cwd: mainRepo });
      shim.reset();
      const wtFallback = await runNode([CHECKER_SRC, '--json', '--', file], { cwd: linkedDir, env: shim.env() });
      assert.equal(wtFallback.status, 1, wtFallback.stderr);
      assert.equal(
        shim.calls().some((line) => line.includes('rev-parse --show-toplevel')),
        true,
        `commondir worktreeConfig must fall back to git rev-parse --show-toplevel; got: ${shim.calls().join('\n')}`,
      );
    })(),
    (async () => {
      if (process.platform === 'win32') return;
      const repo = join(root, 'worktree-config-repo');
      const workDir = join(repo, 'work');
      initRepo(repo);
      mkdirSync(join(workDir, 'generated'), { recursive: true });
      execFileSync('git', ['config', 'core.repositoryformatversion', '1'], { cwd: repo });
      execFileSync('git', ['config', 'extensions.worktreeConfig', 'true'], { cwd: repo });
      execFileSync('git', ['config', '--worktree', 'core.worktree', workDir], { cwd: repo });
      assert.equal(existsSync(join(repo, '.git', 'config.worktree')), true);
      writeFileSync(join(workDir, '.gitignore'), 'generated/\n');
      writeFileSync(join(workDir, 'generated/skip.ts'), 'export const ignored: any = 1;\n');
      writeFileSync(join(workDir, 'clean.ts'), 'export const ok = 1;\n');

      const shim = makeGitShim('worktree-config-shim');
      const dirRes = await runNode([CHECKER_SRC, '.', '--json'], { cwd: workDir, env: shim.env() });
      assert.equal(dirRes.status, 0, dirRes.stderr + dirRes.stdout);
      assert.deepEqual(JSON.parse(dirRes.stdout), []);
      assert.equal(
        shim.calls().some((line) => line.includes('rev-parse --show-toplevel')),
        true,
        `worktreeConfig must fall back to git rev-parse --show-toplevel; got: ${shim.calls().join('\n')}`,
      );
    })(),
    (async () => {
      if (process.platform === 'win32') return;
      const wtRepo = join(root, 'core-worktree-repo');
      const workDir = join(wtRepo, 'work');
      initRepo(wtRepo);
      mkdirSync(join(workDir, 'generated'), { recursive: true });
      execFileSync('git', ['config', 'core.worktree', workDir], { cwd: wtRepo });
      writeFileSync(join(workDir, '.gitignore'), 'generated/\n');
      writeFileSync(join(workDir, 'generated/skip.ts'), 'export const ignored: any = 1;\n');
      writeFileSync(join(workDir, 'clean.ts'), 'export const ok = 1;\n');

      const wtShim = makeGitShim('core-worktree-shim');
      const wtRes = await runNode([CHECKER_SRC, '.', '--json'], { cwd: workDir, env: wtShim.env() });
      assert.equal(wtRes.status, 0, wtRes.stderr + wtRes.stdout);
      assert.deepEqual(JSON.parse(wtRes.stdout), []);
      assert.equal(
        wtShim.calls().some((line) => line.includes('rev-parse --show-toplevel')),
        true,
        `core.worktree must fall back to git rev-parse --show-toplevel; got: ${wtShim.calls().join('\n')}`,
      );

      const bareRepo = join(root, 'core-bare-repo');
      initRepo(bareRepo);
      execFileSync('git', ['config', 'core.bare', 'true'], { cwd: bareRepo });
      const bareFile = join(bareRepo, 'clean.ts');
      writeFileSync(bareFile, 'export const ok = 1;\n');

      const bareShim = makeGitShim('core-bare-shim');
      const bareRes = await runNode([CHECKER_SRC, '--json', '--', bareFile], { cwd: bareRepo, env: bareShim.env() });
      assert.equal(bareRes.status, 0, bareRes.stderr + bareRes.stdout);
      assert.deepEqual(JSON.parse(bareRes.stdout), []);
      assert.equal(
        bareShim.calls().some((line) => line.includes('rev-parse --show-toplevel')),
        true,
        `core.bare must fall back to git rev-parse --show-toplevel; got: ${bareShim.calls().join('\n')}`,
      );
    })(),
    (async () => {
      if (process.platform === 'win32') return;
      const envRepo = join(root, 'env-fallback-repo');
      initRepo(envRepo);
      const file = join(envRepo, 'clean.ts');
      writeFileSync(file, 'export const ok = 1;\n');
      const shim = makeGitShim('env-fallback-shim');
      for (const [name, envOverride] of [
        ['GIT_DIR', { GIT_DIR: join(envRepo, '.git') }],
        ['GIT_WORK_TREE', { GIT_WORK_TREE: envRepo }],
        ['GIT_CEILING_DIRECTORIES', { GIT_CEILING_DIRECTORIES: root }],
      ]) {
        shim.reset();
        const res = await runNode([CHECKER_SRC, '--json', '--', file], { cwd: envRepo, env: shim.env(envOverride) });
        assert.equal(res.status, 0, res.stderr + res.stdout);
        assert.equal(
          shim.calls().some((line) => line.includes('rev-parse --show-toplevel')),
          true,
          `${name} must fall back to git rev-parse --show-toplevel; got: ${shim.calls().join('\n')}`,
        );
      }
    })(),
  ]);
  console.log('feedback: failed, malformed, killed, missing, declaration-skip, and git-free single-file scans passed');
} finally {
  rmSync(root, { recursive: true, force: true });
}
