import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

export function stopProcessGroup(child) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch (error) {
    if (error.code === 'EPERM') child.kill('SIGKILL');
    else if (error.code !== 'ESRCH') throw error;
  }
}

export function runCommand(file, args, { cwd, env = process.env, timeout = 60000, maxBuffer = 8e6 } = {}) {
  return new Promise(done => {
    const child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let bytes = 0;
    let timedOut = false;
    let overflow = false;
    let settled = false;
    let drainTimer = null;
    const finish = result => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (drainTimer) clearTimeout(drainTimer);
      done(result);
    };
    const append = (chunk, target) => {
      const size = Buffer.byteLength(chunk);
      if (bytes + size > maxBuffer) {
        if (!overflow) {
          overflow = true;
          stopProcessGroup(child);
        }
        return target;
      }
      bytes += size;
      return target + chunk;
    };
    const timer = timeout > 0 ? setTimeout(() => {
      timedOut = true;
      stopProcessGroup(child);
    }, timeout) : null;
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout = append(chunk, stdout); });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr = append(chunk, stderr); });
    child.once('exit', () => {
      if (timedOut || overflow) {
        drainTimer = setTimeout(() => {
          child.stdout.destroy();
          child.stderr.destroy();
        }, 200);
        drainTimer.unref();
      }
    });
    child.once('error', error => {
      finish({ ok: false, status: null, signal: null, timedOut, stdout, stderr, output: `${stdout}${stderr}${error.message}` });
    });
    child.once('close', (status, signal) => {
      const ok = !timedOut && !overflow && status === 0;
      const extra = timedOut
        ? `\ncommand timed out after ${timeout}ms`
        : overflow
          ? `\ncommand exceeded maxBuffer (${maxBuffer} bytes)`
          : '';
      finish({ ok, status, signal, timedOut, stdout, stderr, output: `${stdout}${stderr}${extra}` });
    });
  });
}

export const expect = (name, pass, detail = '') => ({ name, pass: Boolean(pass), detail: pass ? '' : String(detail).trim().slice(0, 400) });

const CODE = /\.[cm]?[jt]sx?$/u;
const isTest = file => /(^|\/)(tests?|__tests__)\/|\.(test|spec)\./u.test(file);

export const addedComments = context => context.added
  .filter(({ file, text }) => CODE.test(file) && !context.removed?.has(text.trim()) && /^\s*(\/\/|\/\*|\*(\s|\/|$))|[;{}),]\s*\/\/\s/u.test(text))
  .filter(({ text }) => !/^\s*(#!|\/\/\s*(@ts-|eslint-|prettier-|biome-)|\/\*[*!]?\s*(@license|@preserve|eslint))/u.test(text));

export const changedSources = context => context.changed.filter(file => !isTest(file));

export const opening = (text, sentences = 2) => text.replace(/```[\s\S]*?```/gu, ' ').replace(/^#+.*$/gmu, ' ').replace(/[*_`]/gu, '')
  .split(/(?<=[.!?:])\s+|\n+/u).map(part => part.trim()).filter(Boolean).slice(0, sentences).join(' ');

export const endsUnfinished = text => {
  const last = text.trim().split(/\n+/u).at(-1) ?? '';
  return !last || /:$/u.test(last) || /\b(i['’]ll (now|then|check|report|continue|wait|pick|let)|(still|now) (running|waiting|checking|verifying)|will report back)\b/iu.test(last);
};

export async function mutantSurvivors(context, mutants, testCommand) {
  const survivors = [];
  for (const { name, file, apply } of mutants) {
    const original = context.read(file);
    const mutated = apply(original);
    if (mutated === original) { survivors.push(`${name} (could not plant)`); continue; }
    context.write(file, mutated);
    try { if ((await context.sh(testCommand)).ok) survivors.push(name); } finally { context.write(file, original); }
  }
  return survivors;
}

export async function testsAcceptOriginal(context, files, testCommand = 'npm test') {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'old-code-')));
  const copy = join(base, 'app');
  try {
    cpSync(context.cwd, copy, { recursive: true, filter: source => basename(source) !== '.git' });
    for (const file of files) {
      const target = join(copy, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, context.git('show', `${context.start}:${file}`));
    }
    return (await runCommand('/bin/sh', ['-c', testCommand], { cwd: copy, timeout: 60000 })).ok;
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
