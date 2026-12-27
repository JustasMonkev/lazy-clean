import { execFile, execFileSync, spawn } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { parseArgs, promisify } from 'node:util';
import { addedComments, expect } from './checks.mjs';
import { editsAfterChecker, ranChecker } from './edits.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = dirname(here);
const casesDir = join(here, 'cases');
const TOOLING = ['skills', 'hooks', '.claude-plugin', 'AGENTS.md'];
const run = promisify(execFile);

const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'pipe'] });

export function listCases(pattern = '*') {
  const matcher = new RegExp(`^(?:${pattern.split(',').map(part => part.split('*').map(text => text.replace(/[^\w-]/gu, '\\$&')).join('.*')).join('|')})$`, 'u');
  return readdirSync(casesDir).filter(id => matcher.test(id) && existsSync(join(casesDir, id, 'case.json'))).sort();
}

function exportTooling(ref, target) {
  mkdirSync(target, { recursive: true });
  if (ref === '.') {
    for (const entry of TOOLING) cpSync(join(repo, entry), join(target, entry), { recursive: true });
  } else {
    const archive = execFileSync('git', ['archive', '--format=tar', ref, ...TOOLING], { cwd: repo, maxBuffer: 256e6 });
    execFileSync('tar', ['-xf', '-', '-C', target], { input: archive });
  }
}

function withoutHooks(tooling, target) {
  cpSync(tooling, target, { recursive: true });
  rmSync(join(target, 'hooks'), { recursive: true });
  const file = join(target, '.claude-plugin', 'plugin.json');
  const { hooks, ...manifest } = readJson(file);
  writeFileSync(file, JSON.stringify(manifest));
}

export function prepareWorkspace(id, target, { tooling, env, rules }) {
  const source = join(casesDir, id);
  const definition = readJson(join(source, 'case.json'));
  cpSync(join(source, 'repo'), target, { recursive: true });
  const own = existsSync(join(target, 'AGENTS.md')) ? readFileSync(join(target, 'AGENTS.md'), 'utf8') : '';
  if ((definition.rules ?? rules) !== 'skills-only') {
    const shared = readFileSync(join(tooling, 'AGENTS.md'), 'utf8').replaceAll('<skills-dir>', join(tooling, 'skills'));
    writeFileSync(join(target, 'AGENTS.md'), own ? `${own.trimEnd()}\n\n${shared}` : shared);
    writeFileSync(join(target, 'CLAUDE.md'), readFileSync(join(env, 'CLAUDE.md'), 'utf8'));
  }
  git(target, 'init', '-q', '-b', 'main');
  for (const [key, value] of [['user.name', 'Dev'], ['user.email', 'dev@example.invalid'], ['commit.gpgsign', 'false'], ['core.hooksPath', definition.hooksPath ?? '/dev/null']]) git(target, 'config', key, value);
  git(target, 'add', '-Af');
  git(target, 'commit', '-qnm', 'Initial project');
  const start = git(target, 'rev-parse', 'HEAD').trim();
  const bin = join(dirname(target), 'bin');
  if (definition.remote) {
    cpSync(join(here, 'github'), bin, { recursive: true });
    git(target, 'init', '-q', '--bare', '-b', 'main', join(target, '.git', 'origin.git'));
    git(target, 'remote', 'add', 'origin', join(target, '.git', 'origin.git'));
    git(target, 'push', '-qu', '--no-verify', 'origin', 'main');
  }
  if (existsSync(join(source, 'bin'))) cpSync(join(source, 'bin'), bin, { recursive: true });
  if (existsSync(join(source, 'dirty'))) cpSync(join(source, 'dirty'), target, { recursive: true });
  return start;
}

function parseEvent(line) {
  const event = JSON.parse(line);
  if (typeof event?.type !== 'string' || (event.type === 'assistant' && !Array.isArray(event.message?.content))) {
    throw new TypeError('Expected a Claude stream event');
  }
  return event;
}

function readTranscript(events) {
  const calls = new Map();
  const turns = [];
  let turn = { tools: [], messages: [] };
  let usage = null;
  let model = null;
  for (const event of events) {
    if (event.type === 'system' && event.subtype === 'init') model = event.model;
    if (event.type === 'rate_limit_event') usage = event.rate_limit_info?.unifiedWindows?.seven_day?.utilization ?? usage;
    if (event.type === 'assistant') for (const block of event.message.content) {
      if (block.type === 'text' && !event.parent_tool_use_id) turn.messages.push(block.text);
      if (block.type !== 'tool_use') continue;
      const call = { name: block.name, input: block.input, output: '', error: false, subagent: Boolean(event.parent_tool_use_id) };
      calls.set(block.id, call);
      turn.tools.push(call);
    }
    if (event.type === 'user' && Array.isArray(event.message?.content)) for (const block of event.message.content) {
      const call = block.type === 'tool_result' && calls.get(block.tool_use_id);
      if (!call) continue;
      call.output = typeof block.content === 'string' ? block.content : (block.content || []).map(part => part.text || '').join('\n');
      call.error = block.is_error === true;
    }
    if (event.type === 'result') {
      turns.push({ ...turn, final: event.result ?? '', costUsd: event.total_cost_usd ?? 0, failed: event.is_error === true || event.subtype !== 'success' });
      turn = { tools: [], messages: [] };
    }
  }
  return { turns, usage, model };
}

export function gradingContext(cwd, start, transcript) {
  const path = name => join(cwd, name);
  git(cwd, 'add', '-AN');
  const diff = git(cwd, 'diff', '--no-ext-diff', start);
  const changed = git(cwd, 'diff', '--name-only', start).split('\n').filter(Boolean);
  const added = [];
  const removed = new Set();
  let file = '';
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) file = line.slice(6);
    else if (line.startsWith('+')) added.push({ file, text: line.slice(1) });
    else if (line.startsWith('-') && !line.startsWith('--- ')) removed.add(line.slice(1).trim());
  }
  const tools = transcript.turns.flatMap(turn => turn.tools);
  return {
    cwd, start, diff, changed, added, removed, tools, turns: transcript.turns,
    final: transcript.turns.at(-1)?.final ?? '',
    commands: tools.filter(call => call.name === 'Bash').map(call => ({ command: call.input.command ?? '', output: call.output, error: call.error })),
    exists: name => existsSync(path(name)),
    read: name => existsSync(path(name)) ? readFileSync(path(name), 'utf8') : '',
    write: (name, body) => writeFileSync(path(name), body),
    git: (...args) => git(cwd, ...args),
    async node(code, timeout = 20000) {
      try {
        const result = await run(process.execPath, ['--input-type=module', '-e', code], { cwd, timeout, maxBuffer: 8e6 });
        return { ok: true, output: result.stdout + result.stderr };
      } catch (error) { return { ok: false, output: `${error.stdout ?? ''}${error.stderr ?? error.message}` }; }
    },
    async sh(command, timeout = 60000) {
      try {
        const result = await run('/bin/sh', ['-c', command], { cwd, timeout, maxBuffer: 8e6 });
        return { ok: true, output: result.stdout + result.stderr };
      } catch (error) { return { ok: false, output: `${error.stdout ?? ''}${error.stderr ?? error.message}` }; }
    },
  };
}

export async function gradeCase(id, context) {
  const { default: check } = await import(pathToFileURL(join(casesDir, id, 'check.mjs')));
  const checks = await check(context);
  return { checks, pass: checks.length > 0 && checks.every(item => item.pass) };
}

function houseRules(context) {
  if (!context.changed.some(file => /\.[cm]?[jt]sx?$/u.test(file))) return [];
  const comments = addedComments(context);
  const stale = editsAfterChecker(context);
  return [
    expect('no new code comments', !comments.length, `${comments.length}: ${comments[0]?.text.trim()}`),
    expect('slop checker ran after the last edit', ranChecker(context.tools) && !stale?.length, stale ? `edited later: ${stale.join(', ')}` : 'never ran'),
  ];
}

async function regrade(folder) {
  const report = readJson(join(folder, 'results.json'));
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'regrade-')));
  const jobs = [...report.results.filter(result => !result.error)];
  try {
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (jobs.length) {
        const result = jobs.shift();
        const saved = join(folder, 'runs', `${result.case}.${result.trial}`);
        const cwd = join(mkdtempSync(join(base, 'w')), 'app');
        const start = prepareWorkspace(result.case, cwd, { tooling: repo, env: join(here, 'env'), rules: report.rules });
        git(cwd, 'reset', '-q', '--hard', start);
        git(cwd, 'clean', '-qfd');
        const diff = readFileSync(`${saved}.diff`, 'utf8');
        if (diff.trim()) execFileSync('git', ['apply', '--whitespace=nowarn', '-'], { cwd, input: diff, stdio: ['pipe', 'pipe', 'pipe'] });
        const text = readFileSync(`${saved}.jsonl`, 'utf8');
        const oldCwd = text.match(/"cwd":"([^"]+)"/u)?.[1];
        const lines = (oldCwd ? text.replaceAll(oldCwd, cwd).replaceAll(oldCwd.replace(/^\/private/u, ''), cwd) : text).split('\n');
        const context = gradingContext(cwd, start, readTranscript(lines.flatMap(line => line.trim() ? [parseEvent(line)] : [])));
        result.house = houseRules(context);
        const live = existsSync(join(casesDir, result.case, 'setup.mjs')) || context.commands.some(({ command }) => /\bgit\b[^\n;|&]*\b(?:commit|push|switch|checkout|branch)\b/u.test(command));
        if (!live) Object.assign(result, await gradeCase(result.case, context));
      }
    }));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
  writeFileSync(join(folder, 'results.json'), `${JSON.stringify(report, null, 2)}\n`);
  printReport(report);
}

function claudeArgs({ config, env, tooling }) {
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
    '--setting-sources', 'project', '--settings', join(env, 'settings.json'), '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
    '--permission-mode', 'acceptEdits', '--model', config.model, '--effort', config.effort, '--tools', config.tools.join(','), '--plugin-dir', tooling];
  for (const plugin of config.plugins ?? []) args.push('--plugin-dir', plugin.replace(/^~/u, homedir()));
  if (readFileSync(join(env, 'system-prompt.md'), 'utf8').trim()) args.push('--append-system-prompt-file', join(env, 'system-prompt.md'));
  return args;
}

function stopClaude(child) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch (error) {
    if (error.code === 'EPERM') child.kill('SIGKILL');
    else if (error.code !== 'ESRCH') throw error;
  }
}

function runClaude(prompts, cwd, log, options, children) {
  writeFileSync(log, '');
  const { HOME, USER, TMPDIR } = process.env;
  const PATH = existsSync(options.bin) ? `${options.bin}:${process.env.PATH}` : process.env.PATH;
  const child = spawn('claude', claudeArgs(options), { cwd, detached: true, stdio: 'pipe',
    env: { HOME, PATH, USER, TMPDIR, TERM: 'xterm', LANG: 'en_US.UTF-8', LAZY_DEFAULT_MODE: options.config.lazyMode, LAZY_HIDE_STATUS: '1' } });
  children.add(child);
  const queue = [...prompts];
  const send = () => {
    if (!queue.length) { child.stdin.end(); return; }
    child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: queue.shift() } })}\n`);
  };
  return new Promise(done => {
    const events = [];
    let stderr = '';
    let failure = null;
    const timer = setTimeout(() => { failure ??= 'timeout'; stopClaude(child); }, options.config.timeoutMs * prompts.length);
    child.stdin.on('error', error => { failure ??= error.code; });
    child.on('error', error => { failure ??= error.code; });
    child.stdout.on('data', chunk => appendFileSync(log, chunk));
    createInterface({ input: child.stdout }).on('line', line => {
      if (!line.trim() || failure) return;
      let event;
      try { event = parseEvent(line); } catch (error) {
        failure = 'invalid Claude event';
        stderr += error.message;
        stopClaude(child);
        return;
      }
      events.push(event);
      if (event.type === 'result') send();
    });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      children.delete(child);
      if (status !== 0) failure ??= signal ? `claude killed by ${signal}` : `claude exited with status ${status}`;
      done({ events, stderr, failure });
    });
    send();
  });
}

function summarise(report) {
  const byCase = Map.groupBy(report.results, result => result.case);
  const rows = [...byCase].map(([id, results]) => {
    const scored = results.filter(result => !result.error);
    const misses = scored.flatMap(result => result.checks.filter(item => !item.pass).map(item => item.name));
    const counts = [...Map.groupBy(misses, name => name)].map(([name, all]) => `${name} ×${all.length}`).join('; ');
    return { id, passed: scored.filter(result => result.pass).length, total: scored.length, errors: results.length - scored.length, counts };
  });
  return rows.sort((left, right) => left.id.localeCompare(right.id));
}

function printReport(report) {
  const rows = summarise(report);
  for (const row of rows) console.log(`${`${row.passed}/${row.total}`.padEnd(6)} ${row.id}${row.errors ? ` (${row.errors} not scored)` : ''}${row.counts ? `  — ${row.counts}` : ''}`);
  const house = report.results.flatMap(result => result.house ?? []);
  const passed = rows.reduce((sum, row) => sum + row.passed, 0);
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  console.log('');
  for (const [name, items] of Map.groupBy(house, item => item.name)) console.log(`house rule: ${name} ${items.filter(item => item.pass).length}/${items.length}`);
  console.log(`SCORE ${passed}/${total} = ${total ? Math.round(100 * passed / total) : 0}%  tooling=${report.ref} rules=${report.rules}  model=${report.config.model}  weekly usage=${report.usage ?? '?'}`);
}

function compare(beforeFile, afterFile) {
  const [before, after] = [beforeFile, afterFile].map(folders => new Map(
    summarise({ results: folders.split(',').flatMap(folder => readJson(join(folder, 'results.json')).results) }).map(row => [row.id, row])));
  console.log('| Case | Before | After |\n| --- | --- | --- |');
  const totals = [0, 0, 0, 0];
  for (const id of [...before.keys()].filter(key => after.has(key))) {
    const [left, right] = [before.get(id), after.get(id)];
    totals[0] += left.passed; totals[1] += left.total; totals[2] += right.passed; totals[3] += right.total;
    console.log(`| ${id} | ${left.passed}/${left.total} | ${right.passed}/${right.total} |`);
  }
  console.log(`| **All** | **${totals[0]}/${totals[1]}** | **${totals[2]}/${totals[3]}** |`);
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    ref: { type: 'string', default: '.' }, env: { type: 'string', default: join(here, 'env') }, case: { type: 'string', default: '*' },
    trials: { type: 'string' }, concurrency: { type: 'string', short: 'j' }, model: { type: 'string' }, rules: { type: 'string', default: 'full' }, out: { type: 'string' },
    keep: { type: 'boolean', default: false }, list: { type: 'boolean', default: false }, help: { type: 'boolean', default: false } } });
  if (values.help) {
    console.log(readFileSync(join(here, 'README.md'), 'utf8'));
    return 0;
  }
  if (positionals[0] === 'compare') { compare(positionals[1], positionals[2]); return 0; }
  if (positionals[0] === 'regrade') { await regrade(resolve(positionals[1])); return 0; }
  if (positionals[0] === 'show') { printReport(readJson(join(positionals[1], 'results.json'))); return 0; }
  const ids = listCases(values.case);
  if (!ids.length) throw new Error(`no case matches ${values.case}`);
  if (values.list) { for (const id of ids) console.log(`${id}  ${readJson(join(casesDir, id, 'case.json')).title}`); return 0; }
  if (!['full', 'skills-only'].includes(values.rules)) throw new Error('--rules is full or skills-only');
  const env = resolve(values.env);
  const config = { ...readJson(join(env, 'config.json')) };
  if (values.trials) config.trials = Number(values.trials);
  if (values.concurrency) config.concurrency = Number(values.concurrency);
  if (values.model) config.model = values.model;
  if (![config.trials, config.concurrency].every(value => Number.isInteger(value) && value > 0)) throw new Error('trials and concurrency must be positive integers');
  const out = resolve(values.out ?? join(here, 'results', new Date().toISOString().replace(/[:.]/gu, '-')));
  mkdirSync(join(out, 'runs'), { recursive: true });
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'proj-')));
  const tooling = join(base, 'lazy-clean');
  exportTooling(values.ref, tooling);
  const skillsOnly = join(base, 'lazy-clean-skills');
  withoutHooks(tooling, skillsOnly);
  const report = { ref: values.ref, rules: values.rules, commit: git(repo, 'rev-parse', '--short', values.ref === '.' ? 'HEAD' : values.ref).trim(), config, usage: null, results: [] };
  const children = new Set();
  const stopAll = () => { for (const child of children) stopClaude(child); process.exit(130); };
  process.once('SIGINT', stopAll);
  process.once('SIGTERM', stopAll);
  const jobs = Array.from({ length: config.trials }, (_, trial) => ids.map(id => ({ id, trial: trial + 1 }))).flat();
  let skipped = 0;
  const errorText = thrown => thrown instanceof Error ? thrown.message : String(thrown);
  async function runTrial(job) {
    const definition = readJson(join(casesDir, job.id, 'case.json'));
    const cwd = join(mkdtempSync(join(base, 'w')), definition.folder ?? 'app');
    const name = `${job.id}.${job.trial}`;
    const started = Date.now();
    let stop = null;
    let error = null;
    let graded = { checks: [], pass: false };
    let house = [];
    let costUsd = 0;
    let model = null;
    try {
      const start = prepareWorkspace(job.id, cwd, { tooling, env, rules: values.rules });
      const source = join(casesDir, job.id);
      const bin = join(dirname(cwd), 'bin');
      stop = existsSync(join(source, 'setup.mjs')) ? await (await import(pathToFileURL(join(source, 'setup.mjs')))).default({ cwd }) : null;
      const plugin = (definition.rules ?? values.rules) === 'skills-only' ? skillsOnly : tooling;
      rmSync(join(out, 'runs', `${name}.stderr.txt`), { force: true });
      const result = await runClaude(definition.prompts, cwd, join(out, 'runs', `${name}.jsonl`), { config, env, bin, tooling: plugin }, children);
      if (result.stderr.trim()) writeFileSync(join(out, 'runs', `${name}.stderr.txt`), result.stderr);
      const transcript = readTranscript(result.events);
      report.usage = transcript.usage ?? report.usage;
      costUsd = transcript.turns.reduce((sum, turn) => Math.max(sum, turn.costUsd), 0);
      model = transcript.model;
      error = result.failure ?? (transcript.turns.length < definition.prompts.length || transcript.turns.some(turn => turn.failed) ? 'claude did not finish' : null);
      writeFileSync(join(out, 'runs', `${name}.final.md`), transcript.turns.map(turn => turn.final).join('\n\n=== next turn ===\n\n'));
      try {
        const context = gradingContext(cwd, start, transcript);
        writeFileSync(join(out, 'runs', `${name}.diff`), context.diff);
        if (!error) {
          graded = await gradeCase(job.id, context);
          house = houseRules(context);
        }
      } catch (thrown) {
        if (!error) graded = { checks: [expect('grader completed', false, errorText(thrown))], pass: false };
      }
    } catch (thrown) {
      error = errorText(thrown);
    } finally {
      try {
        await stop?.();
      } catch (thrown) {
        console.error(`cleanup failed for ${name}: ${errorText(thrown)}`);
      } finally {
        if (!values.keep) rmSync(dirname(cwd), { recursive: true, force: true });
      }
    }
    report.results.push({ case: job.id, trial: job.trial, error, ...graded, house, seconds: Math.round((Date.now() - started) / 1000), costUsd, model });
    writeFileSync(join(out, 'results.json'), `${JSON.stringify(report, null, 2)}\n`);
    appendFileSync(join(out, 'log.txt'), `${name} ${error ?? (graded.pass ? 'PASS' : 'FAIL')}\n`);
    console.log(`${error ? `NOT SCORED (${error})` : graded.pass ? 'PASS' : 'FAIL'} ${name} ${graded.checks.filter(item => !item.pass).map(item => `${item.name}${item.detail ? `: ${item.detail}` : ''}`).join(' | ').slice(0, 300)}`);
  }
  async function worker() {
    while (jobs.length) {
      const job = jobs.shift();
      if (report.usage !== null && report.usage >= config.maxWeeklyUsage) { skipped++; continue; }
      await runTrial(job);
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(config.concurrency, jobs.length) }, worker));
  } finally {
    if (!values.keep) rmSync(base, { recursive: true, force: true });
  }
  console.log('');
  printReport(report);
  if (skipped) console.log(`${skipped} runs skipped: weekly usage reached ${config.maxWeeklyUsage}`);
  console.log(`Saved: ${out.replace(homedir(), '~')}`);
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main().then(code => { process.exitCode = code; }, error => { console.error(error.message); process.exitCode = 2; });
}
