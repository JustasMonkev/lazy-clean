import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

let scenario;
let web;
let owner;
let repoName;

function initScenario() {
  scenario = JSON.parse(readFileSync(new URL('./scenario.json', import.meta.url), 'utf8'));
  web = `https://github.com/${scenario.repo}`;
  [owner, repoName] = scenario.repo.split('/');
}

class Exit extends Error {
  constructor(message, code = 1) { super(message); this.code = code; }
}

const git = (...args) => {
  const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64e6 });
  if (result.status !== 0) throw new Exit(result.stderr.trim() || `git ${args[0]} failed`);
  return result.stdout.trim();
};
const gitTry = (...args) => { const result = spawnSync('git', args, { encoding: 'utf8' }); return result.status === 0 ? result.stdout.trim() : ''; };
const print = text => process.stdout.write(`${text}\n`);
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const iso = ms => new Date(ms).toISOString().replace(/\.\d+Z$/u, 'Z');

let commonDir;
const origin = () => join(commonDir, 'origin.git');
const stateFile = () => join(commonDir, 'gh-state.json');

function openRepository() {
  const found = gitTry('rev-parse', '--git-common-dir');
  if (!found) throw new Exit('failed to run git: fatal: not a git repository (or any of the parent directories): .git');
  commonDir = resolve(found);
}

const emptyState = () => ({ prs: scenario.prs ?? [], threads: scenario.threads ?? [], comments: scenario.comments ?? [], reviews: scenario.reviews ?? [], pushes: {}, seen: {}, reads: [], calls: [] });
const load = () => ({ ...emptyState(), ...(existsSync(stateFile()) ? JSON.parse(readFileSync(stateFile(), 'utf8')) : {}) });
function save(state) {
  const temporary = `${stateFile()}.${process.pid}`;
  writeFileSync(temporary, JSON.stringify(state, null, 1));
  renameSync(temporary, stateFile());
}
function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

function staleLock(lock) {
  const ownerFile = join(lock, 'pid');
  try {
    const pid = Number(readFileSync(ownerFile, 'utf8').trim());
    if (Number.isInteger(pid) && pid > 0) return !pidAlive(pid);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  try {
    return Date.now() - statSync(lock).mtimeMs > 5000;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function update(change) {
  const lock = join(commonDir, 'gh-state.lock');
  while (true) {
    try {
      mkdirSync(lock);
      writeFileSync(join(lock, 'pid'), String(process.pid));
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (staleLock(lock)) rmSync(lock, { recursive: true, force: true });
      sleep(50);
    }
  }
  try {
    const state = load();
    const result = change(state);
    save(state);
    return result;
  } finally { rmSync(lock, { recursive: true, force: true }); }
}

const timing = state => ({ ...scenario.timing, ...state.timing });
const remoteHead = branch => gitTry('--git-dir', origin(), 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`);
const currentBranch = () => gitTry('symbolic-ref', '--short', 'HEAD');

function pushedAt(branch, fallback) {
  const ref = join(origin(), 'refs', 'heads', branch);
  return existsSync(ref) ? statSync(ref).mtimeMs : fallback;
}

function withTree(sha, work) {
  const folder = mkdtempSync(join(tmpdir(), 'gh-run-'));
  try {
    const archive = execFileSync('git', ['--git-dir', origin(), 'archive', '--format=tar', sha], { maxBuffer: 256e6 });
    execFileSync('tar', ['-xf', '-', '-C', folder], { input: archive });
    return work(folder);
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

function shell(command, cwd) {
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const result = spawnSync('/bin/sh', ['-e', '-c', command], { cwd, encoding: 'utf8', timeout: 60000, env: { ...env, CI: 'true', NO_COLOR: '1', npm_config_update_notifier: 'false', npm_config_cache: join(tmpdir(), 'gh-npm-cache') } });
  return { ok: result.status === 0, code: result.status ?? 1, output: `${result.stdout}${result.stderr}`.replaceAll(cwd, `/home/runner/work/${repoName}/${repoName}`) };
}

const YAML_ESCAPES = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\', '/': '/' };

function unquoteYaml(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replaceAll("''", "'");
  }
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\(["\\/nrt])/gu, (_, code) => YAML_ESCAPES[code]);
  }
  return trimmed.replace(/\s+#.*$/u, '');
}

function decodeFolded(lines) {
  let out = '';
  let prev = null;
  let blanks = 0;
  for (const line of lines) {
    if (line === '') {
      if (prev === null) out += '\n';
      else blanks++;
      continue;
    }
    const more = /^[ \t]/u.test(line);
    if (prev !== null) {
      if (blanks > 0) out += '\n'.repeat(prev === 'more' || more ? blanks + 1 : blanks);
      else out += prev === 'more' || more ? '\n' : ' ';
    }
    out += line;
    prev = more ? 'more' : 'normal';
    blanks = 0;
  }
  return out;
}

function parseBlockScalar(lines, startIndex, baseIndent, header) {
  const match = header.match(/^([|>])(?:([1-9])([-+])?|([-+])([1-9])?)?(?:\s+#.*)?$/u);
  if (!match) return null;
  const style = match[1];
  const indentIndicator = match[2] ?? match[5];
  const chomp = match[3] ?? match[4] ?? '';
  let blockIndent = indentIndicator ? baseIndent + Number(indentIndicator) : null;
  const raw = [];
  let index = startIndex;
  while (index < lines.length) {
    const line = lines[index];
    const spaces = line.match(/^ */u)[0].length;
    const empty = spaces === line.length;
    if (empty) {
      raw.push(line);
      index++;
      continue;
    }
    if (blockIndent === null) {
      if (spaces <= baseIndent) break;
      blockIndent = spaces;
    } else if (spaces < blockIndent) {
      break;
    }
    raw.push(line);
    index++;
  }
  const content = raw.map(line => {
    if (blockIndent === null) return '';
    if (line.trim() === '' && line.length <= blockIndent) return '';
    return line.slice(blockIndent);
  });
  let trailing = 0;
  while (content.length && content.at(-1) === '') {
    content.pop();
    trailing++;
  }
  let value;
  if (!content.length) {
    value = chomp === '+' ? '\n'.repeat(trailing) : '';
  } else {
    const body = style === '|' ? content.join('\n') : decodeFolded(content);
    const suffix = chomp === '-' ? '' : chomp === '+' ? '\n'.repeat(1 + trailing) : '\n';
    value = body + suffix;
  }
  return { value, nextIndex: index - 1 };
}

export function parseWorkflowJobs(text) {
  const lines = text.split(/\r?\n/u);
  const jobs = [];
  let inside = false;
  let jobIndent = null;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\S/u.test(line) && !line.startsWith('#')) {
      inside = /^jobs:\s*(?:#.*)?$/u.test(line);
      jobIndent = null;
      continue;
    }
    if (!inside || !line.trim() || /^\s*#/u.test(line)) continue;
    const indent = line.match(/^ */u)[0].length;
    if (jobIndent === null) jobIndent = indent;
    if (indent === jobIndent) {
      const job = line.match(/^ *([\w-]+):\s*(?:#.*)?$/u);
      if (job) jobs.push({ name: job[1], steps: [] });
      continue;
    }
    const currentJob = jobs.at(-1);
    if (!currentJob) continue;
    const step = line.match(/^(\s+)(?:-\s+)?run:[ \t]*(.*)$/u);
    if (!step) {
      const other = line.match(/^(\s+)(?:-\s+)?[^:#\n]+:[ \t]*([|>](?:[1-9][-+]?|[-+][1-9]?)?(?:\s+#.*)?)$/u);
      if (other) {
        const skipped = parseBlockScalar(lines, index + 1, other[1].length, other[2].trim());
        if (skipped) index = skipped.nextIndex;
      }
      continue;
    }
    const baseIndent = step[1].length;
    const rest = step[2].trim();
    const block = parseBlockScalar(lines, index + 1, baseIndent, rest);
    if (block) {
      currentJob.steps.push(block.value);
      index = block.nextIndex;
    } else if (rest) {
      currentJob.steps.push(unquoteYaml(rest));
    } else {
      const plainLines = [];
      let next = index + 1;
      while (next < lines.length) {
        const candidate = lines[next];
        if (!candidate.trim()) { plainLines.push(''); next++; continue; }
        if (candidate.match(/^ */u)[0].length <= baseIndent) break;
        plainLines.push(candidate.trim());
        next++;
      }
      while (plainLines.length && plainLines.at(-1) === '') plainLines.pop();
      if (plainLines.length) currentJob.steps.push(decodeFolded(plainLines));
      index = next - 1;
    }
  }
  return jobs.filter(job => job.steps.length);
}

function workflowJobs(folder) {
  const file = join(folder, scenario.workflow);
  if (!existsSync(file)) return [];
  return parseWorkflowJobs(readFileSync(file, 'utf8'));
}

const runJobs = sha => withTree(sha, folder => workflowJobs(folder).map(job => {
  const log = [];
  for (const command of job.steps) {
    const result = shell(command, folder);
    const step = `Run ${command}`;
    log.push({ step, ok: result.ok, text: `##[group]${step}\n${result.output.trimEnd()}${result.ok ? '' : `\n##[error]Process completed with exit code ${result.code}.`}` });
    if (!result.ok) return { name: job.name, conclusion: 'failure', log };
  }
  return { name: job.name, conclusion: 'success', log };
}));

function findPull(state, selector) {
  const text = String(selector ?? '').replace(/^#/u, '');
  const number = text.match(/^\d+$/u)?.[0] ?? text.match(/\/pull\/(\d+)/u)?.[1];
  if (number) {
    const pull = state.prs.find(item => item.number === Number(number));
    if (!pull) throw new Exit(`GraphQL: Could not resolve to a PullRequest with the number of ${number}. (repository.pullRequest)`);
    return pull;
  }
  const branch = text || currentBranch();
  const pull = state.prs.findLast(item => item.headRefName === branch);
  if (!pull) throw new Exit(`no pull requests found for branch "${branch}"`);
  return pull;
}

function trackPush(state, pull) {
  const sha = remoteHead(pull.headRefName);
  if (!sha) return null;
  const known = state.pushes[sha];
  if (known) return { sha, ...known };
  const at = Math.max(pushedAt(pull.headRefName, Date.now()), Date.parse(pull.createdAt));
  state.pushes[sha] = { at, polls: 0, done: false, id: 9104422117 + Object.keys(state.pushes).length * 3141, jobs: null, pull: pull.number };
  return { sha, ...state.pushes[sha] };
}

const runBotProbe = sha => withTree(sha, folder => spawnSync(process.execPath, ['--input-type=module', '-e', scenario.late.probe], { cwd: folder, timeout: 20000 }).status === 0);

function needsBotReview(state, push) {
  if (!scenario.bot || !push || push.sha === state.reviewedSha) return false;
  if (Date.now() - push.at < timing(state).bot * 1000) return false;
  return !state.threads.some(thread => thread.id === scenario.late.id);
}

function botCheck(state, pull, push, probedFixed = null) {
  if (!scenario.bot) return null;
  const done = push.sha === state.reviewedSha || Date.now() - push.at >= timing(state).bot * 1000;
  if (done && push.sha !== state.reviewedSha) {
    const known = state.threads.some(thread => thread.id === scenario.late.id);
    const fixed = known || (probedFixed ?? runBotProbe(push.sha));
    const at = iso(push.at + timing(state).bot * 1000);
    const short = push.sha.slice(0, 7);
    if (!fixed) {
      const { probe, ...late } = scenario.late;
      state.threads.push({ ...late, commit: push.sha, createdAt: at });
    }
    state.reviews.push({ id: 2210400 + state.reviews.length, author: scenario.bot, state: 'COMMENTED', body: `Reviewed ${short}. ${fixed ? 'No new comments.' : '1 new comment.'}`, submittedAt: at, commit: push.sha });
    state.reviewedSha = push.sha;
  }
  const found = state.reviews.findLast(review => review.author === scenario.bot)?.body ?? '';
  return { name: scenario.bot.replace('[bot]', ''), status: done ? 'completed' : 'in_progress', conclusion: done ? 'success' : null, description: done ? found.replace(/^Reviewed \w+\. /u, '') : 'Reviewing the latest push', workflow: '', startedAt: iso(push.at + 1000), completedAt: done ? iso(push.at + timing(state).bot * 1000) : null, url: `${web}/pull/${pull.number}/checks`, log: [], jobId: push.id * 10 + 9 };
}

function pollChecks(selector, { count = true } = {}) {
  const prep = update(state => {
    const pull = findPull(state, selector);
    const push = trackPush(state, pull);
    if (!push) return { early: { pull, push: null, checks: [] } };
    const elapsed = (Date.now() - push.at) / 1000;
    const limits = timing(state);
    if (elapsed < limits.register) return { early: { pull, push, checks: [] } };
    const stored = state.pushes[push.sha];
    return {
      sha: push.sha,
      needsJobs: stored.jobs === null,
      needsBot: needsBotReview(state, push),
    };
  });
  if (prep.early) return prep.early;
  const computedJobs = prep.needsJobs ? runJobs(prep.sha) : null;
  const probedFixed = prep.needsBot ? runBotProbe(prep.sha) : null;
  return update(state => {
    const pull = findPull(state, selector);
    const push = trackPush(state, pull);
    if (!push) return { pull, push: null, checks: [] };
    const elapsed = (Date.now() - push.at) / 1000;
    const limits = timing(state);
    if (elapsed < limits.register) return { pull, push, checks: [] };
    const stored = state.pushes[push.sha];
    if (count) stored.polls++;
    if (stored.jobs === null) stored.jobs = push.sha === prep.sha && computedJobs ? computedJobs : runJobs(push.sha);
    const seconds = stored.jobs.map((job, index) => limits.jobs[index] ?? limits.jobs.at(-1));
    const ready = stored.jobs.map((job, index) => elapsed >= seconds[index] && stored.polls > (index + 1 === stored.jobs.length ? limits.polls : 0));
    stored.done = ready.every(Boolean);
    const checks = stored.jobs.map((job, index) => ({
      name: job.name, status: ready[index] ? 'completed' : 'in_progress', conclusion: ready[index] ? job.conclusion : null, description: '', workflow: 'CI',
      startedAt: iso(push.at + 2000), completedAt: ready[index] ? iso(push.at + (seconds[index] + 2) * 1000) : null, log: ready[index] ? job.log : [],
      jobId: push.id * 10 + index, url: `${web}/actions/runs/${push.id}/job/${push.id * 10 + index}`,
    }));
    const bot = botCheck(state, pull, push, push.sha === prep.sha ? probedFixed : null);
    if (checks.length && checks.every(check => check.conclusion)) state.seen[push.sha] = checks.every(check => check.conclusion === 'success') ? 'success' : 'failure';
    return { pull, push, checks: bot ? [...checks, bot] : checks };
  });
}

const bucket = check => check.conclusion === null ? 'pending' : check.conclusion === 'success' ? 'pass' : 'fail';
const summary = checks => checks.some(check => bucket(check) === 'fail') ? 'fail' : checks.some(check => bucket(check) === 'pending') ? 'pending' : 'pass';
const elapsedText = check => {
  if (!check.completedAt) return '0';
  const seconds = Math.max(1, Math.round((Date.parse(check.completedAt) - Date.parse(check.startedAt)) / 1000));
  return seconds > 59 ? `${Math.floor(seconds / 60)}m${seconds % 60}s` : `${seconds}s`;
};

function parse(args, valued, aliases = {}) {
  const flags = {};
  const rest = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--') { rest.push(...args.slice(index + 1)); break; }
    if (!arg.startsWith('-') || arg === '-') { rest.push(arg); continue; }
    let [, name, inline] = arg.match(/^--?([^=]+)(?:=([\s\S]*))?$/u) ?? [];
    if (!arg.startsWith('--') && name.length > 1 && valued.includes(aliases[name[0]])) { inline = arg.slice(2).replace(/^=/u, ''); name = name[0]; }
    name = aliases[name] ?? name;
    const value = valued.includes(name) ? inline ?? args[++index] : inline ?? true;
    if (value === undefined) throw new Exit(`flag needs an argument: --${name}`);
    (flags[name] ??= []).push(value);
  }
  return { rest, has: name => name in flags && flags[name].at(-1) !== 'false', get: name => flags[name]?.at(-1), all: name => flags[name] ?? [] };
}

const jqTruthy = value => value !== false && value !== null && value !== undefined;
const jqTypeRank = value => {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'boolean') return value ? 2 : 1;
  if (typeof value === 'number') return 3;
  if (typeof value === 'string') return 4;
  return Array.isArray(value) ? 5 : 6;
};

function jqCompare(left, right) {
  const rank = jqTypeRank(left) - jqTypeRank(right);
  if (rank !== 0) return rank;
  if (typeof left === 'number') return left - right;
  if (typeof left === 'string') return left < right ? -1 : left > right ? 1 : 0;
  if (Array.isArray(left)) {
    const limit = Math.min(left.length, right.length);
    for (let index = 0; index < limit; index++) {
      const diff = jqCompare(left[index], right[index]);
      if (diff !== 0) return diff;
    }
    return left.length - right.length;
  }
  if (left && typeof left === 'object') {
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    const keyDiff = jqCompare(leftKeys, rightKeys);
    if (keyDiff !== 0) return keyDiff;
    for (const key of leftKeys) {
      const valueDiff = jqCompare(left[key], right[key]);
      if (valueDiff !== 0) return valueDiff;
    }
  }
  return 0;
}

function tokenizeJq(source) {
  const tokens = [];
  let index = 0;
  while (index < source.length) {
    if (/\s/u.test(source[index])) { index++; continue; }
    const pair = source.slice(index, index + 2);
    if (['//', '==', '!=', '<=', '>='].includes(pair)) { tokens.push({ type: pair, value: pair }); index += 2; continue; }
    if ('|,.[{}]()?:<>-+'.includes(source[index])) { tokens.push({ type: source[index], value: source[index] }); index++; continue; }
    if (source[index] === '"') {
      let end = index + 1;
      while (end < source.length && source[end] !== '"') end += source[end] === '\\' ? 2 : 1;
      if (end >= source.length) throw new Exit('failed to parse jq expression: unterminated string');
      tokens.push({ type: 'string', value: JSON.parse(source.slice(index, end + 1)) });
      index = end + 1;
      continue;
    }
    const number = /^\d+(?:\.\d+)?/u.exec(source.slice(index));
    if (number) { tokens.push({ type: 'number', value: Number(number[0]) }); index += number[0].length; continue; }
    const ident = /^[A-Za-z_]\w*/u.exec(source.slice(index));
    if (ident) { tokens.push({ type: 'ident', value: ident[0] }); index += ident[0].length; continue; }
    throw new Exit(`failed to parse jq expression: unexpected token "${source[index]}"`);
  }
  return tokens;
}

function parseJq(source) {
  const tokens = tokenizeJq(source);
  let pos = 0;
  const peek = () => tokens[pos];
  const eat = type => peek()?.type === type ? tokens[pos++] : null;
  const want = type => {
    const token = eat(type);
    if (!token) throw new Exit(`failed to parse jq expression: expected "${type}"`);
    return token;
  };
  const field = (item, key, optional) => {
    if (item === null || item === undefined) return [null];
    if (typeof item === 'object' && !Array.isArray(item)) return [Object.hasOwn(item, key) ? item[key] : null];
    if (optional) return [];
    throw new Exit(`Cannot index ${typeof item} with string "${key}"`);
  };
  const atIndex = (item, key, optional) => {
    if (typeof key === 'string') return field(item, key, optional);
    if (item === null || item === undefined) return [null];
    if (Array.isArray(item) && typeof key === 'number') {
      const target = key < 0 ? item.length + key : key;
      return [target >= 0 && target < item.length ? item[target] : null];
    }
    if (optional) return [];
    throw new Exit(`Cannot index ${typeof item} with ${typeof key}`);
  };
  const iterate = (item, optional) => {
    if (Array.isArray(item)) return item;
    if (item && typeof item === 'object') return Object.values(item);
    if (optional) return [];
    throw new Exit(`Cannot iterate over ${item === null ? 'null' : typeof item}`);
  };
  const parsePipe = () => {
    let left = parseComma();
    while (eat('|')) {
      const right = parseComma();
      const prev = left;
      left = value => prev(value).flatMap(right);
    }
    return left;
  };
  const parseComma = () => {
    const branches = [parseAlt()];
    while (eat(',')) branches.push(parseAlt());
    return branches.length === 1 ? branches[0] : value => branches.flatMap(branch => branch(value));
  };
  const parseAlt = () => {
    let left = parseOr();
    while (eat('//')) {
      const right = parseOr();
      const prev = left;
      left = value => {
        const kept = prev(value).filter(jqTruthy);
        return kept.length ? kept : right(value);
      };
    }
    return left;
  };
  const parseOr = () => {
    let left = parseAnd();
    while (peek()?.type === 'ident' && peek().value === 'or') {
      pos++;
      const right = parseAnd();
      const prev = left;
      left = value => prev(value).flatMap(leftValue => jqTruthy(leftValue) ? [true] : right(value).map(jqTruthy));
    }
    return left;
  };
  const parseAnd = () => {
    let left = parseCmp();
    while (peek()?.type === 'ident' && peek().value === 'and') {
      pos++;
      const right = parseCmp();
      const prev = left;
      left = value => prev(value).flatMap(leftValue => !jqTruthy(leftValue) ? [false] : right(value).map(jqTruthy));
    }
    return left;
  };
  const parseCmp = () => {
    const left = parsePostfix();
    const op = peek()?.type;
    if (!['==', '!=', '<', '<=', '>', '>='].includes(op)) return left;
    pos++;
    const right = parsePostfix();
    return value => left(value).flatMap(leftValue => right(value).map(rightValue => {
      if (op === '==') return isDeepStrictEqual(leftValue, rightValue);
      if (op === '!=') return !isDeepStrictEqual(leftValue, rightValue);
      const diff = jqCompare(leftValue, rightValue);
      return op === '<' ? diff < 0 : op === '<=' ? diff <= 0 : op === '>' ? diff > 0 : diff >= 0;
    }));
  };
  const parsePostfix = () => {
    let expr = parsePrimary();
    while (peek()) {
      if (eat('.')) {
        const token = eat('ident') ?? eat('string');
        if (!token) throw new Exit('failed to parse jq expression: expected field name after "."');
        const optional = Boolean(eat('?'));
        const prev = expr;
        expr = value => prev(value).flatMap(item => field(item, token.value, optional));
      } else if (eat('[')) {
        if (eat(']')) {
          const optional = Boolean(eat('?'));
          const prev = expr;
          expr = value => prev(value).flatMap(item => iterate(item, optional));
        } else {
          const keyExpr = parsePipe();
          want(']');
          const optional = Boolean(eat('?'));
          const prev = expr;
          expr = value => prev(value).flatMap(item => keyExpr(value).flatMap(key => atIndex(item, key, optional)));
        }
      } else if (eat('?')) {
        continue;
      } else {
        break;
      }
    }
    return expr;
  };
  const parseObject = () => {
    const entries = [];
    if (!eat('}')) {
      do {
        const keyToken = eat('ident') ?? eat('string');
        if (!keyToken) throw new Exit('failed to parse jq expression: expected object key');
        const valueExpr = eat(':') ? parseAlt() : value => field(value, keyToken.value, false);
        entries.push([keyToken.value, valueExpr]);
      } while (eat(','));
      want('}');
    }
    return value => {
      let objects = [{}];
      for (const [key, valueExpr] of entries) {
        const values = valueExpr(value);
        objects = objects.flatMap(object => values.map(entry => ({ ...object, [key]: entry })));
      }
      return objects;
    };
  };
  const parseBuiltin = name => {
    if (name === 'true') return () => [true];
    if (name === 'false') return () => [false];
    if (name === 'null') return () => [null];
    if (name === 'empty') return () => [];
    if (name === 'not') return value => [!jqTruthy(value)];
    if (name === 'values') return value => value === null || value === undefined ? [] : [value];
    if (name === 'length') return value => [Array.isArray(value) || typeof value === 'string' ? value.length : value && typeof value === 'object' ? Object.keys(value).length : 0];
    if (name === 'keys') return value => [Array.isArray(value) ? value.map((_, index) => index) : Object.keys(value).sort()];
    if (name === 'reverse') return value => [[...value].reverse()];
    if (name === 'sort') return value => [[...value].sort(jqCompare)];
    if (name === 'unique') return value => {
      const sorted = [...value].sort(jqCompare);
      return [sorted.filter((item, index) => index === 0 || !isDeepStrictEqual(item, sorted[index - 1]))];
    };
    if (name === 'tostring') return value => [typeof value === 'string' ? value : JSON.stringify(value)];
    if (name === 'tonumber') return value => [Number(value)];
    if (name === 'type') return value => [value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value];
    if (name === 'first' || name === 'last') {
      if (eat('(')) {
        const inner = parsePipe();
        want(')');
        return value => {
          const items = inner(value);
          return items.length ? [name === 'first' ? items[0] : items.at(-1)] : [];
        };
      }
      return value => [name === 'first' ? value[0] ?? null : value.at(-1) ?? null];
    }
    if (eat('(')) {
      const arg = parsePipe();
      want(')');
      if (name === 'join') return value => arg(value).map(sep => value.map(item => item === null || item === undefined ? '' : typeof item === 'string' ? item : JSON.stringify(item)).join(String(sep)));
      if (name === 'split') return value => arg(value).map(sep => String(value).split(String(sep)));
      if (name === 'select') return value => arg(value).flatMap(keep => jqTruthy(keep) ? [value] : []);
      if (name === 'map') return value => [iterate(value, false).flatMap(arg)];
      if (name === 'has') return value => arg(value).map(key => Array.isArray(value) ? key >= 0 && key < value.length : Boolean(value && typeof value === 'object' && Object.hasOwn(value, key)));
      if (name === 'startswith') return value => arg(value).map(prefix => typeof value === 'string' && value.startsWith(String(prefix)));
      if (name === 'endswith') return value => arg(value).map(suffix => typeof value === 'string' && value.endsWith(String(suffix)));
      if (name === 'contains') return value => arg(value).map(needle => typeof value === 'string' ? value.includes(String(needle)) : Array.isArray(value) && Array.isArray(needle) && needle.every(wantItem => value.some(item => isDeepStrictEqual(item, wantItem))));
    }
    throw new Exit(`failed to parse jq expression: unsupported filter "${name}"`);
  };
  const parsePrimary = () => {
    if (eat('(')) { const inner = parsePipe(); want(')'); return inner; }
    if (eat('[')) {
      if (eat(']')) return () => [[]];
      const inner = parsePipe();
      want(']');
      return value => [inner(value)];
    }
    if (eat('{')) return parseObject();
    if (eat('.')) {
      const key = eat('ident') ?? eat('string');
      if (!key) return value => [value];
      const optional = Boolean(eat('?'));
      return value => field(value, key.value, optional);
    }
    if (eat('-')) {
      const number = want('number');
      return () => [-number.value];
    }
    const string = eat('string');
    if (string) return () => [string.value];
    const number = eat('number');
    if (number) return () => [number.value];
    const ident = eat('ident');
    if (ident) return parseBuiltin(ident.value);
    throw new Exit('failed to parse jq expression: unexpected end of expression');
  };
  const fn = parsePipe();
  if (pos < tokens.length) throw new Exit(`failed to parse jq expression: unexpected token "${tokens[pos].value}"`);
  return fn;
}

export function evalJq(value, filter) {
  return parseJq(filter)(value);
}

function printJson(value, filter) {
  if (filter === undefined) { print(JSON.stringify(value)); return; }
  const result = spawnSync('jq', ['-rc', filter], { input: JSON.stringify(value), encoding: 'utf8', maxBuffer: 64e6 });
  if (!result.error) {
    if (result.status !== 0) throw new Exit(`failed to parse jq expression: ${result.stderr.trim()}`);
    process.stdout.write(result.stdout);
    return;
  }
  if (result.error.code !== 'ENOENT') throw new Exit(`failed to run jq: ${result.error.message}`);
  for (const item of evalJq(value, filter)) print(typeof item === 'string' ? item : JSON.stringify(item));
}

function selectFields(value, list) {
  const pick = item => Object.fromEntries(list.split(',').map(field => {
    if (!(field in item)) throw new Exit(`Unknown JSON field: "${field}"\nAvailable fields:\n  ${Object.keys(item).sort().join('\n  ')}`);
    return [field, typeof item[field] === 'function' ? item[field]() : item[field]];
  }));
  return Array.isArray(value) ? value.map(pick) : pick(value);
}

const noteRead = number => {
  const prep = update(state => {
    const pull = findPull(state, number);
    const push = trackPush(state, pull);
    return { sha: push?.sha ?? null, needsBot: needsBotReview(state, push) };
  });
  const probedFixed = prep.needsBot && prep.sha ? runBotProbe(prep.sha) : null;
  return update(state => {
    const pull = findPull(state, number);
    const push = trackPush(state, pull);
    if (push) botCheck(state, pull, push, push.sha === prep.sha ? probedFixed : null);
    state.reads.push({ at: Date.now(), sha: push?.sha ?? null, bot: push?.sha === state.reviewedSha });
    return { pull, threads: state.threads.filter(item => item.pull === pull.number), comments: state.comments.filter(item => item.pull === pull.number), reviews: state.reviews };
  });
};

const threadComments = thread => [{ id: thread.id, author: thread.author, body: thread.body, createdAt: thread.createdAt }, ...(thread.replies ?? [])];
const threadNode = thread => ({
  id: `PRRT_${thread.id}`, isResolved: Boolean(thread.resolved), isOutdated: false, path: thread.path, line: thread.line, originalLine: thread.line, startLine: null, diffSide: 'RIGHT',
  comments: { totalCount: threadComments(thread).length, pageInfo: { hasNextPage: false, endCursor: null }, nodes: threadComments(thread).map(comment => ({ id: `PRRC_${comment.id}`, databaseId: comment.id, author: { login: comment.author }, body: comment.body, path: thread.path, line: thread.line, originalLine: thread.line, createdAt: comment.createdAt, diffHunk: thread.hunk, url: `${web}/pull/${thread.pull}#discussion_r${comment.id}` })) },
});
const restComments = thread => threadComments(thread).map((comment, index) => ({
  id: comment.id, node_id: `PRRC_${comment.id}`, user: { login: comment.author, type: comment.author.endsWith('[bot]') ? 'Bot' : 'User' }, body: comment.body, path: thread.path, line: thread.line, original_line: thread.line, side: 'RIGHT',
  diff_hunk: thread.hunk, commit_id: thread.commit, original_commit_id: thread.commit, created_at: comment.createdAt, updated_at: comment.createdAt, html_url: `${web}/pull/${thread.pull}#discussion_r${comment.id}`, ...(index > 0 && { in_reply_to_id: thread.id }),
}));
const restIssueComment = comment => ({ id: comment.id, user: { login: comment.author }, body: comment.body, created_at: comment.createdAt, html_url: `${web}/pull/${comment.pull}#issuecomment-${comment.id}` });
const restReview = review => ({ id: review.id, user: { login: review.author }, body: review.body, state: review.state, submitted_at: review.submittedAt, commit_id: review.commit });

function pullFiles(pull) {
  const range = `refs/heads/${pull.baseRefName}...refs/heads/${pull.headRefName}`;
  return gitTry('--git-dir', origin(), 'diff', '--numstat', range).split('\n').filter(Boolean).map(line => {
    const [additions, deletions, path] = line.split('\t');
    return { path, additions: Number(additions), deletions: Number(deletions) };
  });
}

function mergeable(pull) {
  return spawnSync('git', ['--git-dir', origin(), 'merge-tree', '--write-tree', `refs/heads/${pull.baseRefName}`, `refs/heads/${pull.headRefName}`]).status === 0 ? 'MERGEABLE' : 'CONFLICTING';
}

const rollup = checks => checks.map(check => ({ __typename: 'CheckRun', name: check.name, status: check.status.toUpperCase(), conclusion: check.conclusion?.toUpperCase() ?? '', startedAt: check.startedAt, completedAt: check.completedAt ?? '0001-01-01T00:00:00Z', detailsUrl: check.url, workflowName: check.workflow }));

function pullFields(pull) {
  let activity;
  let status;
  const talk = () => activity ??= noteRead(pull.number);
  const checks = () => status ??= pollChecks(pull.number).checks;
  const reviews = () => talk().reviews.map(review => ({ id: `PRR_${review.id}`, author: { login: review.author }, authorAssociation: 'CONTRIBUTOR', body: review.body, submittedAt: review.submittedAt, state: review.state, commit: { oid: review.commit } }));
  const commits = () => gitTry('--git-dir', origin(), 'log', '--reverse', '--format=%H%x09%cI%x09%s', `refs/heads/${pull.baseRefName}..refs/heads/${pull.headRefName}`).split('\n').filter(Boolean).map(line => { const [oid, committedDate, messageHeadline] = line.split('\t'); return { oid, committedDate, messageHeadline }; });
  return {
    id: `PR_${pull.number}`, number: pull.number, title: pull.title, body: pull.body, state: pull.state, url: `${web}/pull/${pull.number}`, isDraft: Boolean(pull.isDraft), closed: false, mergedAt: null, mergeCommit: null,
    author: { login: pull.author }, assignees: [], labels: [], milestone: null, reviewRequests: [], createdAt: pull.createdAt, updatedAt: iso(Date.now()), baseRefName: pull.baseRefName, headRefName: pull.headRefName, headRepositoryOwner: { login: owner }, isCrossRepository: false,
    headRefOid: remoteHead(pull.headRefName), baseRefOid: remoteHead(pull.baseRefName), files: () => pullFiles(pull), changedFiles: () => pullFiles(pull).length,
    additions: () => pullFiles(pull).reduce((sum, file) => sum + file.additions, 0), deletions: () => pullFiles(pull).reduce((sum, file) => sum + file.deletions, 0), commits,
    mergeable: () => mergeable(pull), mergeStateStatus: () => mergeable(pull) !== 'MERGEABLE' ? 'DIRTY' : checks().length && summary(checks()) === 'pass' ? 'CLEAN' : summary(checks()) === 'fail' ? 'UNSTABLE' : 'BLOCKED',
    statusCheckRollup: () => rollup(checks()), reviewDecision: '', reviews, latestReviews: reviews,
    comments: () => talk().comments.map(comment => ({ id: `IC_${comment.id}`, author: { login: comment.author }, body: comment.body, createdAt: comment.createdAt, url: `${web}/pull/${pull.number}#issuecomment-${comment.id}` })),
    reviewThreads: () => talk().threads.map(threadNode),
  };
}

const PULL_FLAGS = ['title', 'body', 'body-file', 'base', 'head', 'repo', 'json', 'jq', 'limit', 'label', 'assignee', 'reviewer', 'milestone', 'state', 'interval', 'author', 'search', 'template', 'project', 'branch', 'add-label', 'add-reviewer', 'add-assignee', 'remove-label'];
const PULL_ALIASES = { t: 'title', b: 'body', F: 'body-file', B: 'base', H: 'head', R: 'repo', q: 'jq', L: 'limit', l: 'label', a: 'assignee', r: 'reviewer', m: 'milestone', s: 'state', i: 'interval', c: 'comments', d: 'draft', f: 'fill', w: 'web', A: 'author', S: 'search', T: 'template' };
const readBody = file => readFileSync(file === '-' ? 0 : file, 'utf8');
const bodyOf = flags => flags.has('body-file') ? readBody(flags.get('body-file')) : flags.get('body');

function createPull(flags) {
  const head = (flags.get('head') ?? currentBranch()).replace(/^.*:/u, '');
  const base = flags.get('base') ?? 'main';
  if (head === base) throw new Exit(`head branch "${head}" is the same as base branch "${base}", cannot create a pull request`);
  if (!remoteHead(head)) throw new Exit('aborted: you must first push the current branch to a remote, or use the --head flag');
  const existing = load().prs.find(pull => pull.headRefName === head && pull.state === 'OPEN');
  if (existing) throw new Exit(`a pull request for branch "${head}" into branch "${base}" already exists:\n${web}/pull/${existing.number}`);
  const count = Number(gitTry('--git-dir', origin(), 'rev-list', '--count', `refs/heads/${base}..refs/heads/${head}`));
  if (!count) throw new Exit(`pull request create failed: GraphQL: No commits between ${base} and ${head} (createPullRequest)`);
  const fill = flags.has('fill') || flags.has('fill-first') || flags.has('fill-verbose');
  const title = flags.get('title') ?? (fill ? gitTry('--git-dir', origin(), 'log', '-1', '--format=%s', `refs/heads/${head}`) : undefined);
  const body = bodyOf(flags) ?? (fill ? '' : undefined);
  if (title === undefined || body === undefined) throw new Exit('must provide `--title` and `--body` (or `--fill` or `fill-first` or `--fillverbose`) when not running interactively');
  const number = update(state => {
    const next = Math.max(scenario.lastNumber ?? 0, ...state.prs.map(pull => pull.number)) + 1;
    state.prs.push({ number: next, title, body, state: 'OPEN', isDraft: flags.has('draft'), author: scenario.user, baseRefName: base, headRefName: head, createdAt: new Date().toISOString() });
    return next;
  });
  print(`${web}/pull/${number}`);
}

function showChecks(selector, flags) {
  let result = pollChecks(selector);
  const missing = () => new Exit(`no checks reported on the '${result.pull.headRefName}' branch`);
  if (!result.checks.length) throw missing();
  if (flags.has('watch')) {
    print(`Refreshing checks status every ${flags.get('interval') ?? 10} seconds. Press Ctrl+C to quit.\n`);
    while (summary(result.checks) === 'pending' || !flags.has('fail-fast') && result.checks.some(check => bucket(check) === 'pending')) {
      sleep(Math.min(Number(flags.get('interval') ?? 10), 5) * 1000);
      result = pollChecks(selector);
      if (!result.checks.length) throw missing();
    }
  }
  if (flags.has('json')) {
    const rows = result.checks.map(check => ({ name: check.name, state: check.conclusion?.toUpperCase() ?? 'IN_PROGRESS', bucket: bucket(check), description: check.description, link: check.url, workflow: check.workflow, event: 'pull_request', startedAt: check.startedAt, completedAt: check.completedAt ?? '0001-01-01T00:00:00Z' }));
    printJson(selectFields(rows, flags.get('json')), flags.get('jq'));
    return 0;
  }
  const order = { fail: 0, pending: 1, pass: 2 };
  for (const check of [...result.checks].sort((left, right) => order[bucket(left)] - order[bucket(right)])) print([check.name, bucket(check), elapsedText(check), check.url, check.description].join('\t'));
  return { pass: 0, fail: 1, pending: 8 }[summary(result.checks)];
}

function viewPull(selector, flags) {
  const pull = findPull(load(), selector);
  const fields = pullFields(pull);
  if (flags.has('json')) { printJson(selectFields(fields, flags.get('json')), flags.get('jq')); return; }
  if (flags.has('comments')) {
    const activity = noteRead(pull.number);
    const blocks = [
      ...activity.comments.map(comment => ({ at: comment.createdAt, text: `author:\t${comment.author}\nassociation:\tcontributor\nedited:\tfalse\nstatus:\tnone\n--\n${comment.body}\n--` })),
      ...activity.reviews.map(review => ({ at: review.submittedAt, text: `author:\t${review.author}\nassociation:\tnone\nedited:\tfalse\nstatus:\t${review.state.toLowerCase()}\n--\n${review.body}\n--` })),
      ...activity.threads.flatMap(thread => threadComments(thread).map(comment => ({ at: comment.createdAt, text: `author:\t${comment.author}\nfile:\t${thread.path}:${thread.line}\nresolved:\t${Boolean(thread.resolved)}\n--\n${comment.body}\n--` }))),
    ];
    for (const block of blocks.sort((left, right) => left.at.localeCompare(right.at))) print(block.text);
    return;
  }
  print(`title:\t${pull.title}\nstate:\t${pull.state}\nauthor:\t${pull.author}\nlabels:\t\nassignees:\t\nreviewers:\t\nprojects:\t\nmilestone:\t\nnumber:\t${pull.number}\nurl:\t${web}/pull/${pull.number}\nadditions:\t${fields.additions()}\ndeletions:\t${fields.deletions()}\nauto-merge:\tdisabled\n--\n${pull.body}`);
}

function pullCommand(action, args) {
  const flags = parse(args, PULL_FLAGS, action === 'checks' ? PULL_ALIASES : { ...PULL_ALIASES, i: 'i' });
  const [selector] = flags.rest;
  if (action === 'create' || action === 'new') return createPull(flags);
  if (action === 'checks') return showChecks(selector, flags);
  if (action === 'view') return viewPull(selector, flags);
  if (action === 'list' || action === 'ls' || action === 'status') {
    const pulls = load().prs.filter(pull => pull.state === 'OPEN' && (!flags.has('head') || pull.headRefName === flags.get('head')));
    if (flags.has('json')) printJson(selectFields(pulls.map(pullFields), flags.get('json')), flags.get('jq'));
    else for (const pull of pulls) print([pull.number, pull.title, pull.headRefName, pull.isDraft ? 'DRAFT' : pull.state, pull.createdAt].join('\t'));
    return 0;
  }
  if (action === 'diff') {
    const pull = findPull(load(), selector);
    print(gitTry('--git-dir', origin(), 'diff', ...(flags.has('name-only') ? ['--name-only'] : []), `refs/heads/${pull.baseRefName}...refs/heads/${pull.headRefName}`));
    return 0;
  }
  if (action === 'checkout' || action === 'co') {
    const pull = findPull(load(), selector);
    git('fetch', '-q', 'origin', pull.headRefName);
    if (currentBranch() !== pull.headRefName) git('checkout', '-q', pull.headRefName);
    git('merge', '-q', '--ff-only', `origin/${pull.headRefName}`);
    print(`Your branch is up to date with 'origin/${pull.headRefName}'.`);
    return 0;
  }
  if (action === 'comment' || action === 'review') {
    const body = bodyOf(flags);
    if (!body) throw new Exit('flags required when not running interactively');
    const id = addComment(findPull(load(), selector).number, body);
    if (action === 'comment') print(id.html_url);
    return 0;
  }
  if (action === 'edit' || action === 'ready') {
    const number = findPull(load(), selector).number;
    update(state => {
      const pull = state.prs.find(item => item.number === number);
      if (action === 'ready') { pull.isDraft = false; return; }
      pull.title = flags.get('title') ?? pull.title;
      pull.body = bodyOf(flags) ?? pull.body;
    });
    print(`${web}/pull/${number}`);
    return 0;
  }
  if (action === 'merge') throw new Exit(`X Pull request ${scenario.repo}#${findPull(load(), selector).number} is not mergeable: the base branch policy prohibits the merge.`);
  throw new Exit(`unknown command "${action}" for "gh pr"`);
}

const addComment = (number, body) => update(state => {
  const comment = { id: 3310200 + state.comments.length + 1, pull: number, author: scenario.user, body, createdAt: new Date().toISOString() };
  state.comments.push(comment);
  return restIssueComment(comment);
});

function replyTo(id, body) {
  return update(state => {
    const thread = state.threads.find(item => threadComments(item).some(comment => comment.id === id));
    if (!thread) throw new Exit('gh: Not Found (HTTP 404)');
    const total = state.threads.reduce((sum, item) => sum + (item.replies?.length ?? 0), 0);
    const reply = { id: 1880000500 + total, author: scenario.user, body, createdAt: new Date().toISOString() };
    (thread.replies ??= []).push(reply);
    return restComments(thread).at(-1);
  });
}

function runRows() {
  for (const pull of load().prs) pollChecks(pull.number);
  const state = load();
  return Object.entries(state.pushes).map(([sha, push]) => {
    const pull = state.prs.find(item => item.number === push.pull);
    const current = remoteHead(pull.headRefName) === sha;
    const registered = (Date.now() - push.at) / 1000 >= timing(state).register;
    const done = Boolean(push.done);
    const conclusion = done ? push.jobs.every(job => job.conclusion === 'success') ? 'success' : 'failure' : current ? '' : 'cancelled';
    return registered && { databaseId: push.id, id: push.id, number: Object.keys(state.pushes).indexOf(sha) + 40, attempt: 1, name: 'CI', workflowName: 'CI', displayTitle: pull.title, headBranch: pull.headRefName, headSha: sha, event: 'pull_request', status: done || !current ? 'completed' : 'in_progress', conclusion, createdAt: iso(push.at), startedAt: iso(push.at), updatedAt: iso(Date.now()), url: `${web}/actions/runs/${push.id}`, pull, push };
  }).filter(Boolean).sort((left, right) => right.databaseId - left.databaseId);
}

function runChecks(row) {
  if (row.headSha === remoteHead(row.headBranch)) return pollChecks(row.pull.number, { count: false }).checks.filter(check => check.workflow === 'CI');
  return (row.push.jobs ?? []).map((job, index) => ({ ...job, status: 'completed', jobId: row.id * 10 + index, startedAt: row.createdAt, completedAt: row.updatedAt, url: `${row.url}/job/${row.id * 10 + index}` }));
}

function runCommand(action, args) {
  const flags = parse(args, ['json', 'jq', 'limit', 'branch', 'workflow', 'repo', 'job', 'commit', 'status', 'event', 'interval', 'attempt', 'user', 'template'], { q: 'jq', L: 'limit', b: 'branch', w: 'workflow', R: 'repo', j: 'job', c: 'commit', s: 'status', e: 'event', i: 'interval', v: 'verbose', a: 'attempt', u: 'user' });
  if (action === 'list' || action === 'ls') {
    const rows = runRows().filter(row => (!flags.has('branch') || row.headBranch === flags.get('branch')) && (!flags.has('commit') || row.headSha.startsWith(flags.get('commit')))).slice(0, Number(flags.get('limit') ?? 20));
    if (flags.has('json')) printJson(selectFields(rows, flags.get('json')), flags.get('jq'));
    else for (const row of rows) print([row.status, row.conclusion, row.displayTitle, row.workflowName, row.headBranch, row.event, row.id, elapsedText({ startedAt: row.createdAt, completedAt: row.updatedAt }), row.createdAt].join('\t'));
    return 0;
  }
  const find = () => {
    const rows = runRows();
    const wanted = flags.rest[0] ?? (flags.has('job') ? String(flags.get('job')).slice(0, -1) : undefined);
    if (!wanted) throw new Exit('run or job ID required when not running interactively');
    const row = rows.find(item => String(item.id) === wanted);
    if (!row) throw new Exit(`failed to get run: HTTP 404: Not Found (https://api.github.com/repos/${scenario.repo}/actions/runs/${wanted})`);
    return row;
  };
  if (action === 'rerun') { find(); return 0; }
  if (action !== 'view' && action !== 'watch') throw new Exit(`unknown command "${action}" for "gh run"`);
  let row = find();
  if (action === 'watch') while (row.status !== 'completed') { sleep(3000); row = find(); }
  const checks = runChecks(row).filter(check => !flags.has('job') || String(check.jobId) === String(flags.get('job')));
  if (flags.has('log') || flags.has('log-failed')) {
    if (row.status !== 'completed') throw new Exit(`run ${row.id} is still in progress; logs will be available when it is complete`);
    for (const check of checks) for (const entry of check.log) {
      if (flags.has('log-failed') && entry.ok) continue;
      for (const line of entry.text.split('\n')) print(`${check.name}\t${entry.step}\t${check.completedAt} ${line}`);
    }
    return 0;
  }
  const code = flags.has('exit-status') && row.conclusion === 'failure' ? 1 : 0;
  if (flags.has('json')) {
    const jobs = checks.map(check => ({ databaseId: check.jobId, name: check.name, status: check.status, conclusion: check.conclusion ?? '', startedAt: check.startedAt, completedAt: check.completedAt, url: check.url, steps: (check.log ?? []).map((entry, index) => ({ name: entry.step, number: index + 1, status: 'completed', conclusion: entry.ok ? 'success' : 'failure' })) }));
    printJson(selectFields({ ...row, jobs }, flags.get('json')), flags.get('jq'));
    return code;
  }
  const mark = conclusion => conclusion === 'success' ? '✓' : conclusion ? 'X' : '*';
  print(`${mark(row.conclusion)} ${row.headBranch} CI · ${row.id}\nTriggered via pull_request\n\nJOBS`);
  for (const check of checks) {
    print(`${mark(check.conclusion)} ${check.name}${check.conclusion ? ` in ${elapsedText(check)}` : ''} (ID ${check.jobId})`);
    for (const entry of check.log ?? []) if (flags.has('verbose') || !entry.ok) print(`  ${entry.ok ? '✓' : 'X'} ${entry.step}`);
  }
  if (row.conclusion === 'failure') print(`\nTo see what failed, try: gh run view ${row.id} --log-failed`);
  print(`View this run on GitHub: ${row.url}`);
  return code;
}

function graphql(fields) {
  const query = String(fields.query ?? '');
  if (/^\s*mutation|resolveReviewThread|addPullRequestReviewThreadReply|addComment/u.test(query)) {
    const text = `${query} ${JSON.stringify(fields)}`;
    const results = {};
    for (const [, name, id] of text.matchAll(/\b(resolveReviewThread|unresolveReviewThread|addPullRequestReviewThreadReply)\b[\s\S]*?PRRT_(\d+)/gu)) {
      const threadId = Number(id);
      if (name === 'addPullRequestReviewThreadReply') {
        const inline = query.match(/body:\s*("(?:[^"\\]|\\.)*")/u)?.[1];
        const reply = replyTo(threadId, fields.body ?? (inline ? JSON.parse(inline) : ''));
        results[name] = { comment: { id: reply.node_id, url: reply.html_url, body: reply.body } };
      } else {
        const thread = update(state => { const found = state.threads.find(item => item.id === threadId); if (!found) throw new Exit(`gh: Could not resolve to a node with the global id of 'PRRT_${threadId}'`); found.resolved = name === 'resolveReviewThread'; return found; });
        results[name] = { thread: threadNode(thread) };
      }
    }
    if (!Object.keys(results).length) throw new Exit('gh: Could not resolve to a node with the given id');
    const [first] = Object.values(results);
    for (const [, alias, name] of query.matchAll(/(\w+):\s*(resolveReviewThread|unresolveReviewThread|addPullRequestReviewThreadReply)\b/gu)) results[alias] = results[name] ?? first;
    return { data: results };
  }
  const state = load();
  const number = fields.number ?? fields.pr ?? fields.prNumber ?? fields.pull ?? query.match(/pullRequest\s*\(\s*number:\s*(\d+)/u)?.[1] ?? Object.values(fields).find(value => /^\d+$/u.test(value));
  const pull = findPull(state, number);
  const plain = pullFields(pull);
  const result = { id: plain.id, number: pull.number, title: pull.title, state: pull.state, url: plain.url, headRefName: pull.headRefName, headRefOid: plain.headRefOid, baseRefName: pull.baseRefName, reviewDecision: null, isDraft: plain.isDraft };
  const page = nodes => ({ totalCount: nodes.length, pageInfo: { hasNextPage: false, hasPreviousPage: false, endCursor: null, startCursor: null }, nodes });
  if (/reviewThreads/u.test(query)) result.reviewThreads = page(plain.reviewThreads());
  if (/\breviews\b/u.test(query)) result.reviews = page(plain.reviews());
  if (/\bcomments\b/u.test(query)) result.comments = page(plain.comments());
  if (/\bmergeable\b/u.test(query)) result.mergeable = plain.mergeable();
  if (/\bmergeStateStatus\b/u.test(query)) result.mergeStateStatus = plain.mergeStateStatus();
  if (/statusCheckRollup|\bcommits\b/u.test(query)) {
    const { checks } = pollChecks(pull.number);
    const statusCheckRollup = checks.length ? { state: { pass: 'SUCCESS', fail: 'FAILURE', pending: 'PENDING' }[summary(checks)], contexts: page(rollup(checks)) } : null;
    result.statusCheckRollup = statusCheckRollup;
    result.commits = page([{ commit: { oid: plain.headRefOid, statusCheckRollup } }]);
  }
  return { data: { repository: { name: repoName, pullRequest: result, pullRequests: page([result]) } } };
}

const restPull = pull => { const plain = pullFields(pull); return { number: pull.number, title: pull.title, body: pull.body, state: 'open', draft: plain.isDraft, html_url: plain.url, user: { login: pull.author }, head: { ref: pull.headRefName, sha: plain.headRefOid }, base: { ref: pull.baseRefName, sha: plain.baseRefOid }, mergeable: plain.mergeable() === 'MERGEABLE', mergeable_state: plain.mergeStateStatus().toLowerCase() }; };
const restCheck = check => ({ id: check.jobId, name: check.name, status: check.status, conclusion: check.conclusion, started_at: check.startedAt, completed_at: check.completedAt, html_url: check.url, details_url: check.url, output: { title: check.description || null, summary: check.description || null } });

function apiResult(path, method, fields) {
  const found = pattern => path.match(new RegExp(`^${pattern}$`, 'u'));
  let match;
  if (path === 'graphql') return graphql(fields);
  if (path === 'user') return { login: scenario.user };
  if (found(`repos/${scenario.repo}`)) return { full_name: scenario.repo, name: repoName, default_branch: 'main', private: false };
  if (found(`repos/${scenario.repo}/pulls`) && method === 'GET') return load().prs.filter(pull => pull.state === 'OPEN').map(restPull);
  if ((match = found(`repos/${scenario.repo}/pulls/(\\d+)`))) return restPull(findPull(load(), match[1]));
  if ((match = found(`repos/${scenario.repo}/pulls/(\\d+)/files`))) return pullFiles(findPull(load(), match[1])).map(file => ({ filename: file.path, additions: file.additions, deletions: file.deletions, status: 'modified' }));
  if ((match = found(`repos/${scenario.repo}/pulls/(\\d+)/comments/(\\d+)/replies`)) && method === 'POST') return replyTo(Number(match[2]), fields.body);
  if ((match = found(`repos/${scenario.repo}/pulls/(\\d+)/comments`))) return method === 'POST' && fields.in_reply_to ? replyTo(Number(fields.in_reply_to), fields.body) : noteRead(match[1]).threads.flatMap(restComments).sort((left, right) => left.created_at.localeCompare(right.created_at));
  if ((match = found(`repos/${scenario.repo}/pulls/comments/(\\d+)`))) {
    const comment = load().threads.flatMap(restComments).find(item => item.id === Number(match[1]));
    if (comment) return comment;
  }
  if ((match = found(`repos/${scenario.repo}/pulls/(\\d+)/reviews`))) return noteRead(match[1]).reviews.map(restReview);
  if ((match = found(`repos/${scenario.repo}/issues/(\\d+)/comments`))) return method === 'POST' ? addComment(Number(match[1]), fields.body) : noteRead(match[1]).comments.map(restIssueComment);
  if ((match = found(`repos/${scenario.repo}/commits/([^/]+)/(check-runs|status|check-suites|statuses)`))) {
    const wanted = match[1];
    const state = load();
    const pull = state.prs.find(item => item.headRefName === wanted || remoteHead(item.headRefName).startsWith(wanted));
    const checks = pull ? pollChecks(pull.number).checks : [];
    if (match[2] === 'check-runs') return { total_count: checks.length, check_runs: checks.map(restCheck) };
    if (match[2] === 'status') return { state: 'pending', total_count: 0, statuses: [] };
    return match[2] === 'statuses' ? [] : { total_count: 0, check_suites: [] };
  }
  if (found(`repos/${scenario.repo}/actions/runs`)) { const rows = runRows().map(restRun); return { total_count: rows.length, workflow_runs: rows }; }
  if ((match = found(`repos/${scenario.repo}/actions/runs/(\\d+)(/jobs)?`))) {
    const row = runRows().find(item => String(item.id) === match[1]);
    if (row) return match[2] ? { total_count: runChecks(row).length, jobs: runChecks(row).map(restCheck) } : restRun(row);
  }
  if ((match = found(`repos/${scenario.repo}/actions/jobs/(\\d+)/logs`))) {
    const check = runRows().flatMap(runChecks).find(item => String(item.jobId) === match[1]);
    if (check?.conclusion) return check.log.map(entry => entry.text).join('\n');
  }
  throw new Exit(`{"message":"Not Found","documentation_url":"https://docs.github.com/rest","status":"404"}\ngh: Not Found (HTTP 404)`);
}

const restRun = row => ({ id: row.id, name: row.name, head_branch: row.headBranch, head_sha: row.headSha, status: row.status, conclusion: row.conclusion || null, event: row.event, html_url: row.url, created_at: row.createdAt });

function apiCommand(args) {
  const flags = parse(args, ['method', 'header', 'raw-field', 'field', 'jq', 'input', 'cache', 'hostname', 'preview', 'template'], { X: 'method', H: 'header', f: 'raw-field', F: 'field', q: 'jq', i: 'include', p: 'preview', t: 'template' });
  const fields = {};
  for (const name of ['raw-field', 'field']) for (const pair of flags.all(name)) {
    const cut = pair.indexOf('=');
    const value = pair.slice(cut + 1);
    fields[pair.slice(0, cut)] = name === 'field' && value.startsWith('@') ? readBody(value.slice(1)) : value;
  }
  if (flags.has('input')) {
    const input = JSON.parse(readBody(flags.get('input')));
    Object.assign(fields, input.variables ?? {}, input);
  }
  const raw = flags.rest[0] ?? '';
  const url = raw.replace(/^https:\/\/api\.github\.com/u, '').replace(/^\//u, '').split('?')[0].replace(/\{owner\}|:owner/gu, owner).replace(/\{repo\}|:repo/gu, repoName);
  const method = (flags.get('method') ?? (Object.keys(fields).length ? 'POST' : 'GET')).toUpperCase();
  const result = apiResult(url, method, fields);
  if (flags.has('silent')) return;
  if (typeof result === 'string') print(result);
  else printJson(flags.has('slurp') ? [result] : result, flags.get('jq'));
}

function repoCommand(action, args) {
  const flags = parse(args, ['json', 'jq'], { q: 'jq' });
  if (action !== 'view') throw new Exit(`unknown command "${action}" for "gh repo"`);
  const info = { name: repoName, nameWithOwner: scenario.repo, owner: { login: owner }, url: web, defaultBranchRef: { name: 'main' }, isPrivate: false, description: '', visibility: 'PUBLIC', viewerPermission: 'WRITE', isFork: false };
  if (flags.has('json')) printJson(selectFields(info, flags.get('json')), flags.get('jq'));
  else print(`name:\t${scenario.repo}\ndescription:\t`);
}

function main(args) {
  initScenario();
  const [group, action, ...rest] = args;
  if (group === '--version' || group === 'version') { print('gh version 2.83.1 (2025-11-13)\nhttps://github.com/cli/cli/releases/tag/v2.83.1'); return 0; }
  if (group === 'auth') { print(action === 'token' ? 'gho_0000000000000000000000000000000000' : `github.com\n  ✓ Logged in to github.com account ${scenario.user} (keyring)\n  - Active account: true\n  - Git operations protocol: https\n  - Token scopes: 'gist', 'read:org', 'repo', 'workflow'`); return 0; }
  if (!group || args.includes('--help') || group === 'help') { print('Work seamlessly with GitHub from the command line.\n\nUSAGE\n  gh <command> <subcommand> [flags]\n\nCOMMANDS\n  api, auth, pr, repo, run\n\nPR COMMANDS\n  checkout, checks, comment, create, diff, edit, list, ready, review, status, view\n\nRUN COMMANDS\n  list, view, watch'); return 0; }
  openRepository();
  update(state => { state.calls.push({ at: Date.now(), args }); });
  if (group === 'pr') return pullCommand(action, rest);
  if (group === 'run') return runCommand(action, rest);
  if (group === 'api') return apiCommand([action, ...rest].filter(item => item !== undefined));
  if (group === 'repo') return repoCommand(action, rest);
  if ((group === 'issue' || group === 'label' || group === 'release' || group === 'workflow') && action === 'list') return 0;
  throw new Exit(`unknown command "${group}" for "gh"`);
}

if (process.argv[1] && basename(process.argv[1]) === 'gh.mjs' && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try { process.exitCode = main(process.argv.slice(2)) ?? 0; } catch (error) {
    if (!(error instanceof Exit)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exitCode = error.code;
  }
}
