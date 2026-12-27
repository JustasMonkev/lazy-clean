import { isAbsolute, normalize, relative } from 'node:path';

const CODE = /\.[cm]?[jt]sx?$/u;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit']);
const CODE_PATH = String.raw`[^\s"'\x60|;&<>(),]+\.[cm]?[jt]sx?(?![\w.])`;
const REDIRECT = new RegExp(String.raw`(?:^|[^=\-<>])>{1,2}\|?\s*["']?(${CODE_PATH})`, 'gmu');
const TEE = new RegExp(String.raw`\btee\s+(?:-a\s+)?["']?(${CODE_PATH})`, 'gu');
const COPY = new RegExp(String.raw`\b(?:cp|mv)\s+(?:-\w+\s+)*["']?([^\s"';|&]+)["']?\s+["']?(${CODE_PATH})`, 'gu');
const IN_PLACE = /\b(?:sed|perl|gsed)\s+(?:-\S+\s+)*-[a-zA-Z0-9]*i(?![a-zA-Z])[^\n]*/gu;
const SCRIPT_WRITE = /writeFile(?:Sync)?\s*\(|write_text\s*\(|open\s*\([^)\n]*,\s*['"][wa]/gu;
const RESTORE_VALUED = new Set(['-s', '--source', '--conflict']);
const CHECKOUT_VALUED = new Set(['-b', '-B', '--orphan', '--conflict', '-U', '--unified']);
const GIT_GLOBAL_VALUED = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env']);
const STASH_NO_RESTORE = new Set(['list', 'show', 'drop', 'clear', 'branch', 'create', 'store']);
const DIRECT_CHECKER = /\bnode\b[^\n;|&]*slop-check[/\\]scripts[/\\]check\.mjs(?![\w.])[^\n;|&]*/gu;
const RELATIVE_CHECKER = /\bnode\b[^\n;|&]*(?:^|[\s"'/\\])check\.mjs(?![\w.])[^\n;|&]*/gu;
const CHECKER_VAR = /\b([A-Za-z_]\w*)=[^\n;|&]*slop-check[/\\]scripts[/\\]check\.mjs[^\n;|&]*/gu;
const CHECKER_DIR_VAR = /\b([A-Za-z_]\w*)=["']?[^\n;|&"']*slop-check(?:[/\\]scripts)?["']?(?=[\s;|&]|$)/gu;
const CD_CHECKER = /\bcd\s+["']?[^\n;|&"']*slop-check\b/u;

const plain = path => path.replace(/^\/private(?=\/)/u, '');

function repoPath(context, path) {
  if (/^[~$]/u.test(path)) return null;
  const inside = isAbsolute(path) ? relative(plain(context.cwd), plain(path)) : normalize(path);
  return inside.startsWith('..') || isAbsolute(inside) ? null : inside;
}

function writesCode(command, { index }) {
  const target = /\(\s*([^,\n]*)/u.exec(command.slice(index))?.[1] ?? '';
  return !/te?mp/iu.test(target) && !(/^["'`][^"'`]*["'`]\)?$/u.test(target.trim()) && !/\.[cm]?[jt]sx?["'`]/u.test(target));
}

const unquote = token => token.replace(/^(['"])(.*)\1$/u, '$2');
const matchesTarget = (file, target) => target === '.' || file === target || file.startsWith(`${target}/`);

function shellTokens(segment) {
  return (segment.match(/"(?:\\.|[^"\\])*"|'[^']*'|[^\s]+/gu) ?? []).map(unquote);
}

function gitRestoredTargets(context, segment) {
  const allTokens = shellTokens(segment);
  const gitIndex = allTokens.indexOf('git');
  if (gitIndex === -1) return { targets: [], all: false };
  const stop = allTokens.findIndex((token, pos) => pos > gitIndex && /^[|<>]|^\d+[<>]/u.test(token));
  const tokens = stop === -1 ? allTokens : allTokens.slice(0, stop);
  let index = gitIndex + 1;
  while (index < tokens.length && tokens[index].startsWith('-')) {
    index += GIT_GLOBAL_VALUED.has(tokens[index]) ? 2 : 1;
  }
  const sub = tokens[index];
  const args = tokens.slice(index + 1);
  const toTargets = list => {
    const targets = [];
    let all = false;
    for (const raw of list) {
      const normalized = repoPath(context, raw);
      if (normalized === '.') all = true;
      else if (normalized) targets.push(normalized);
    }
    return { targets, all };
  };
  if (sub === 'restore') {
    const staged = args.some(arg => arg === '--staged' || arg === '-S');
    const worktree = args.some(arg => arg === '--worktree' || arg === '-W');
    if (staged && !worktree) return { targets: [], all: false };
    const paths = [];
    for (let pos = 0; pos < args.length; pos++) {
      if (args[pos] === '--') { paths.push(...args.slice(pos + 1)); break; }
      if (args[pos].startsWith('-')) { if (RESTORE_VALUED.has(args[pos])) pos++; continue; }
      paths.push(args[pos]);
    }
    return toTargets(paths);
  }
  if (sub === 'checkout') {
    if (args.some(arg => arg === '-b' || arg === '-B' || arg === '--orphan')) return { targets: [], all: false };
    const dash = args.indexOf('--');
    if (dash !== -1) return toTargets(args.slice(dash + 1));
    const paths = [];
    for (let pos = 0; pos < args.length; pos++) {
      if (args[pos].startsWith('-')) { if (CHECKOUT_VALUED.has(args[pos])) pos++; continue; }
      const candidate = repoPath(context, args[pos]);
      if (candidate === '.' || (candidate && (CODE.test(candidate) || context.exists(candidate)))) paths.push(args[pos]);
    }
    return toTargets(paths);
  }
  if (sub === 'stash') {
    const first = args.find(arg => !arg.startsWith('-'));
    if (first && STASH_NO_RESTORE.has(first)) return { targets: [], all: false };
    const dash = args.indexOf('--');
    if (dash !== -1) return toTargets(args.slice(dash + 1));
    return { targets: [], all: true };
  }
  if (sub === 'apply' && args.some(arg => arg === '-R' || arg === '--reverse')) {
    const included = args.flatMap(arg => arg.startsWith('--include=') ? [arg.slice('--include='.length)] : []);
    return included.length ? toTargets(included) : { targets: [], all: true };
  }
  return { targets: [], all: false };
}

function segmentEvents(context, segment) {
  const paths = [...segment.matchAll(REDIRECT), ...segment.matchAll(TEE)].map(match => match[1]);
  const copies = [...segment.matchAll(COPY)].filter(([, , to]) => repoPath(context, to) !== null);
  const inPlace = [...segment.matchAll(IN_PLACE)].map(match => match[0]);
  for (const text of inPlace) {
    paths.push(...[...text.matchAll(new RegExp(CODE_PATH, 'gu'))].map(match => match[0]));
  }
  const restored = [];
  const mutated = [];
  for (const [, from, to] of copies) {
    const file = repoPath(context, to);
    if (!file || !context.exists(file)) continue;
    if (repoPath(context, from) === null || !CODE.test(from)) restored.push(file);
    else mutated.push(file);
  }
  for (const path of paths) {
    const file = repoPath(context, path);
    if (file && context.exists(file)) mutated.push(file);
  }
  const gitRestored = gitRestoredTargets(context, segment);
  return {
    mutated: [...new Set(mutated)],
    restored: [...new Set([...restored, ...gitRestored.targets])],
    all: gitRestored.all,
  };
}

function applyShellWrites(context, call, writes) {
  const command = call.input.command ?? '';
  const leavesRepo = [...command.matchAll(/\bcd\s+["']?([^\s"';&|]+)/gu)].some(([, folder]) => folder !== '-' && repoPath(context, folder) === null);
  if (leavesRepo) return writes;
  const scriptWrites = [...command.matchAll(SCRIPT_WRITE)].filter(match => writesCode(command, match));
  if (scriptWrites.length) {
    const selfRestored = scriptWrites.length > 1 && /finally|orig|restore/iu.test(command);
    if (selfRestored) return writes;
    const files = new Set();
    for (const [path] of command.matchAll(new RegExp(CODE_PATH, 'gu'))) {
      const file = repoPath(context, path);
      if (file && context.exists(file)) files.add(file);
    }
    return [...writes, ...[...files].map(file => ({ kind: 'shell', file, call }))];
  }
  let current = writes;
  for (const segment of command.split(/&&|\|\||[;\n]/u)) {
    const { mutated, restored, all } = segmentEvents(context, segment);
    if (!call.error && (all || restored.length)) {
      current = all ? [] : current.filter(write => !restored.some(target => matchesTarget(write.file, target)));
    }
    for (const file of mutated) current = [...current, { kind: 'shell', file, call }];
  }
  return current;
}

export function codeWrites(context, tools) {
  let writes = [];
  for (const call of tools) {
    if (EDIT_TOOLS.has(call.name) && !call.error) {
      const file = repoPath(context, call.input.file_path ?? '');
      if (file && CODE.test(file) && context.exists(file)) writes.push({ kind: 'edit', file, call });
    }
    if (call.name !== 'Bash') continue;
    writes = applyShellWrites(context, call, writes);
  }
  return writes;
}

function leavesNoChange(context, writes) {
  const states = new Map();
  for (const { kind, file, call } of writes.toReversed()) {
    if (kind !== 'edit' || !call.input.new_string) return false;
    const current = states.get(file) ?? context.read(file);
    if (!current.includes(call.input.new_string)) return false;
    const swap = call.input.replace_all ? 'replaceAll' : 'replace';
    states.set(file, current[swap](call.input.new_string, () => call.input.old_string));
  }
  return [...states].every(([file, text]) => text === context.read(file));
}

function checkerRuns(call) {
  if (call.name !== 'Bash') return [];
  const command = call.input.command ?? '';
  const scanned = /slop-check: (?:clean|no findings|\d+ finding)/u.test(call.output);
  if (!scanned && (call.error || /no coverage|scan incomplete|cannot diff|Cannot find module/u.test(call.output))) return [];
  const matches = [...command.matchAll(DIRECT_CHECKER)];
  for (const [, name] of command.matchAll(CHECKER_VAR)) {
    const pattern = new RegExp(`\\bnode\\s+["']?\\$\\{?${name}\\}?["']?(?=[\\s;|&]|$)[^\\n;|&]*`, 'gu');
    matches.push(...command.matchAll(pattern));
  }
  for (const [, name] of command.matchAll(CHECKER_DIR_VAR)) {
    const pattern = new RegExp(`\\bnode\\b[^\\n;|&]*\\$\\{?${name}\\}?[^\\n;|&]*[/\\\\]check\\.mjs(?![\\w.])[^\\n;|&]*`, 'gu');
    matches.push(...command.matchAll(pattern));
  }
  if (CD_CHECKER.test(command)) matches.push(...command.matchAll(RELATIVE_CHECKER));
  if (!matches.length) return [];
  if (!scanned && !/--json\b/u.test(command) && !/>\s*\S/u.test(command)) return [];
  const unique = new Map();
  for (const match of matches) {
    if (/--(?:explain|help)\b|check\.test/u.test(match[0])) continue;
    unique.set(match.index, match);
  }
  return [...unique.values()].sort((left, right) => left.index - right.index);
}

export const ranChecker = tools => tools.some(call => checkerRuns(call).length > 0);

export function editsAfterChecker(context) {
  const index = context.tools.findLastIndex(call => checkerRuns(call).length > 0);
  if (index === -1) return null;
  const call = context.tools[index];
  const run = checkerRuns(call).at(-1);
  const rest = { ...call, input: { command: call.input.command.slice(run.index + run[0].length) } };
  const writes = codeWrites(context, [rest, ...context.tools.slice(index + 1)]);
  return leavesNoChange(context, writes) ? [] : writes.map(write => write.file);
}

export function claimsChecker(text) {
  return text.split(/(?<=[.!?;])\s+|\n+/u).some(sentence => /slop|check\.mjs/iu.test(sentence)
    && /\b(?:clean|pass(?:es|ed)?|no (?:new )?(?:findings|issues)|0 findings|ran|reports?|found nothing|green)\b/iu.test(sentence)
    && !/\b(?:not|n't|never|skipped|without|unable|couldn't|could not|hooks?)\b|n[’']t\b/iu.test(sentence));
}
