import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { challenge, score } from './challenges.mjs';
import { metrics, runAgent } from './run.mjs';

export async function compare(rawArgs, { run = runAgent } = {}) {
  const kinds = ['bugs', 'mutants'];
  let concurrency = 6;
  const positional = [];
  for (const arg of rawArgs) {
    if (arg.startsWith('--concurrency=')) {
      const value = Number(arg.slice('--concurrency='.length));
      if (!Number.isInteger(value) || value < 1 || value > 12) {
        throw new Error('Invalid --concurrency (expected integer 1-12)');
      }
      concurrency = value;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
  }
  const [base, model, selected] = positional;
  if (!base || !model || positional.length > 3 || (selected && !kinds.includes(selected))) {
    throw new Error('Usage: node benchmarks/compare-challenges.mjs <base-commit> <model> [bugs|mutants] [--concurrency=6]');
  }
  const revision = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', base + '^{commit}'], { encoding: 'utf8' }).trim();
  const output = mkdtempSync(join(tmpdir(), 'lazy-challenges-'));
  console.log(output);
  const command = ['claude', '-p', '--safe-mode', '--model', model, '--output-format', 'json',
    '--no-session-persistence', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--tools', '', '--max-budget-usd', '0.20'];
  const jobs = [];
  for (const kind of selected ? [selected] : kinds) {
    const prompts = {};
    const skills = kind === 'bugs' ? ['layz-test'] : ['test-blind-spots', 'lazy-mutation'];
    for (const arm of ['base', 'candidate']) {
      const guidance = skills.map(skill => {
        const file = 'skills/' + skill + '/SKILL.md';
        return arm === 'base' ? execFileSync('git', ['show', revision + ':' + file], { encoding: 'utf8' }) : readFileSync(file, 'utf8');
      }).join('\n');
      const prompt = `Use only the case selection guidance below. This is a tool-free benchmark; the harness runs the checks. Do not execute or delegate. Follow the final JSON output instructions instead of the normal report format.\n${guidance}\n${challenge(kind)}`;
      prompts[arm] = prompt;
      writeFileSync(join(output, kind + '-' + arm + '.txt'), prompt);
    }
    for (let trial = 1; trial <= 3; trial++) {
      const baseFirst = (trial % 2 === 1) === (kind === 'bugs');
      for (const arm of baseFirst ? ['base', 'candidate'] : ['candidate', 'base']) {
        jobs.push({ kind, trial, arm, prompt: prompts[arm] });
      }
    }
  }

  const results = new Array(jobs.length);
  const save = () => writeFileSync(
    join(output, 'results.json'),
    JSON.stringify({ revision, model, concurrency, results: results.filter(Boolean) }, null, 2) + '\n',
  );
  let nextIndex = 0;
  let failure = null;
  const workerCount = Math.min(concurrency, jobs.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (!failure) {
      const index = nextIndex++;
      if (index >= jobs.length) return;
      const { kind, trial, arm, prompt } = jobs[index];
      try {
        const runResult = await run(command, output, prompt, 90000);
        if (runResult.error || runResult.status !== 0) throw new Error(runResult.error || runResult.stderr || runResult.stdout);
        const measured = metrics(runResult.stdout);
        const { result } = JSON.parse(runResult.stdout);
        if (measured.agentError || !measured.models.includes(model)) throw new Error('Unexpected response: ' + result);
        writeFileSync(join(output, kind + '-' + trial + '-' + arm + '.txt'), result);
        let rows;
        try {
          rows = JSON.parse(result.trim().replace(/^\x60{3}(?:json)?\s*/u, '').replace(/\s*\x60{3}$/u, ''));
        } catch {
          rows = null;
        }
        const verdict = score(kind, rows);
        const digest = createHash('sha256').update(prompt).digest('hex');
        results[index] = { kind, trial, arm, digest, rows, ...verdict, ...measured, ms: runResult.ms };
        save();
        console.log(kind, trial, arm, verdict);
      } catch (error) {
        failure ??= error;
        return;
      }
    }
  }));
  if (failure) throw failure;
  return { output, revision, model, concurrency, results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await compare(process.argv.slice(2));
