import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { challenge, score } from './challenges.mjs';
import { metrics, runAgent } from './run.mjs';

async function compare([base, model, selected]) {
  const kinds = ['bugs', 'mutants'];
  if (!base || !model || (selected && !kinds.includes(selected))) throw new Error('Usage: node benchmarks/compare-challenges.mjs <base-commit> <model> [bugs|mutants]');
  const revision = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', base + '^{commit}'], {encoding: 'utf8'}).trim();
  const output = mkdtempSync(join(tmpdir(), 'lazy-challenges-'));
  console.log(output);
  const command = ['claude', '-p', '--safe-mode', '--model', model, '--output-format', 'json',
    '--no-session-persistence', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--tools', '', '--max-budget-usd', '0.20'];
  const results = [];
  for (const kind of selected ? [selected] : kinds) {
    const prompts = {};
    const skills = kind === 'bugs' ? ['layz-test'] : ['test-blind-spots', 'lazy-mutation'];
    for (const arm of ['base', 'candidate']) {
      const guidance = skills.map(skill => {
        const file = 'skills/' + skill + '/SKILL.md';
        return arm === 'base' ? execFileSync('git', ['show', revision + ':' + file], {encoding: 'utf8'}) : readFileSync(file, 'utf8');
      }).join('\n');
      const prompt = `Use only the case selection guidance below. This is a tool-free benchmark; the harness runs the checks. Do not execute or delegate. Follow the final JSON output instructions instead of the normal report format.\n${guidance}\n${challenge(kind)}`;
      prompts[arm] = prompt;
      writeFileSync(join(output, kind + '-' + arm + '.txt'), prompt);
    }
    for (let trial = 1; trial <= 3; trial++) {
      const baseFirst = (trial % 2 === 1) === (kind === 'bugs');
      for (const arm of baseFirst ? ['base', 'candidate'] : ['candidate', 'base']) {
        const prompt = prompts[arm];
        const run = await runAgent(command, output, prompt, 90000);
        if (run.error || run.status !== 0) throw new Error(run.error || run.stderr || run.stdout);
        const measured = metrics(run.stdout);
        const {result} = JSON.parse(run.stdout);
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
        results.push({kind, trial, arm, digest, rows, ...verdict, ...measured, ms: run.ms});
        writeFileSync(join(output, 'results.json'), JSON.stringify({revision, model, results}, null, 2) + '\n');
        console.log(kind, trial, arm, verdict);
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await compare(process.argv.slice(2));
