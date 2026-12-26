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
      const shim = join(root, 'git-shim');
      mkdirSync(repo, { recursive: true });
      mkdirSync(shim, { recursive: true });
      execFileSync('git', ['init', '-q'], { cwd: repo });
      const file = join(repo, 'app.ts');
      writeFileSync(file, 'export const value: any = 1;\n');
      const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
      const logFile = join(root, 'git-calls.log');
      writeFileSync(join(shim, 'git'), `#!/usr/bin/env node
const fs = require('node:fs');
fs.appendFileSync(${JSON.stringify(logFile)}, process.argv.slice(2).join(' ') + '\\n');
const res = require('node:child_process').spawnSync(${JSON.stringify(realGit)}, process.argv.slice(2), { stdio: 'inherit' });
process.exit(res.status ?? 1);
`);
      chmodSync(join(shim, 'git'), 0o755);
      const res = await runNode([CHECKER_SRC, '--json', '--', file], {
        cwd: repo,
        env: { ...process.env, PATH: `${shim}:${process.env.PATH}` },
      });
      assert.equal(res.status, 1, res.stderr);
      assert.equal(JSON.parse(res.stdout)[0].rule, 'no-any');
      const calls = existsSync(logFile) ? readFileSync(logFile, 'utf8').trim() : '';
      assert.equal(calls, '', `explicit file scan must not invoke git; got: ${calls}`);

      writeFileSync(join(repo, '.gitignore'), 'ignored-dir/\n');
      mkdirSync(join(repo, 'ignored-dir'), { recursive: true });
      writeFileSync(join(repo, 'ignored-dir/skip.ts'), 'export const ignored: any = 1;\n');
      execFileSync('git', ['add', '.gitignore', 'app.ts'], { cwd: repo });
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'init'], { cwd: repo });
      writeFileSync(file, 'export const value: any = 1;\nexport const added: any = 2;\n');
      const sinceRes = await runNode([CHECKER_SRC, '--since=HEAD', '--json'], {
        cwd: repo,
        env: { ...process.env, PATH: `${shim}:${process.env.PATH}` },
      });
      assert.equal(sinceRes.status, 1, sinceRes.stderr);
      assert.equal(JSON.parse(sinceRes.stdout).length, 1);
      const sinceCalls = readFileSync(logFile, 'utf8').trim().split('\n');
      assert.equal(sinceCalls.filter((line) => line.includes('rev-parse')).length, 1, sinceCalls.join('\n'));
      assert.equal(sinceCalls.filter((line) => line.includes('--ignored')).length, 0, sinceCalls.join('\n'));

      const dirRes = await runNode([CHECKER_SRC, '.', '--json'], {
        cwd: repo,
        env: { ...process.env, PATH: `${shim}:${process.env.PATH}` },
      });
      assert.equal(dirRes.status, 1, dirRes.stderr);
      assert.equal(JSON.parse(dirRes.stdout).some((finding) => finding.path.includes('ignored-dir')), false);
    })(),
  ]);
  console.log('feedback: failed, malformed, killed, missing, declaration-skip, and git-free single-file scans passed');
} finally {
  rmSync(root, { recursive: true, force: true });
}
