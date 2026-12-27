import { isAbsolute, normalize, relative } from 'node:path';

const CODE = /\.[cm]?[jt]sx?$/u;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit']);
const CODE_PATH = String.raw`[^\s"'\x60|;&<>(),]+\.[cm]?[jt]sx?(?![\w.])`;
const REDIRECT = new RegExp(String.raw`(?:^|[^=\-<>])>{1,2}\|?\s*["']?(${CODE_PATH})`, 'gmu');
const TEE = new RegExp(String.raw`\btee\s+(?:-a\s+)?["']?(${CODE_PATH})`, 'gu');
const COPY = new RegExp(String.raw`\b(?:cp|mv)\s+(?:-\w+\s+)*["']?([^\s"';|&]+)["']?\s+["']?(${CODE_PATH})`, 'gu');
const IN_PLACE = /\b(?:sed|perl|gsed)\s+(?:-\S+\s+)*-[a-zA-Z0-9]*i(?![a-zA-Z])[^\n]*/gu;
const SCRIPT_WRITE = /writeFile(?:Sync)?\s*\(|write_text\s*\(|open\s*\([^)\n]*,\s*['"][wa]/gu;
const GIT_RESTORE = /\bgit\s+(?:checkout|restore|stash|apply)\b(?!\s+(?:list|show|-b)\b)/u;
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

function writtenByShell(context, command) {
  const leavesRepo = [...command.matchAll(/\bcd\s+["']?([^\s"';&|]+)/gu)].some(([, folder]) => folder !== '-' && repoPath(context, folder) === null);
  if (leavesRepo) return { files: [], restores: false };
  const paths = [...command.matchAll(REDIRECT), ...command.matchAll(TEE)].map(match => match[1]);
  const copies = [...command.matchAll(COPY)].filter(([, , to]) => repoPath(context, to) !== null);
  const scriptWrites = [...command.matchAll(SCRIPT_WRITE)].filter(match => writesCode(command, match));
  const inPlace = [...command.matchAll(IN_PLACE)].map(match => match[0]);
  for (const text of [...inPlace, ...(scriptWrites.length ? [command] : [])]) {
    paths.push(...[...text.matchAll(new RegExp(CODE_PATH, 'gu'))].map(match => match[0]));
  }
  const changes = [];
  for (const path of [...paths, ...copies.map(copy => copy[2])]) {
    const file = repoPath(context, path);
    if (file && context.exists(file)) changes.push(file);
  }
  const copiedBack = copies.some(([, from]) => repoPath(context, from) === null || !CODE.test(from));
  const undone = GIT_RESTORE.test(command) || copiedBack || (scriptWrites.length > 1 && /finally|orig|restore/iu.test(command));
  const mutates = inPlace.length > 0 || scriptWrites.length > 0 || paths.length > 0;
  if (undone && mutates) return { files: [], restores: false };
  return { files: changes, restores: undone };
}

export function codeWrites(context, tools) {
  const writes = [];
  for (const call of tools) {
    if (EDIT_TOOLS.has(call.name) && !call.error) {
      const file = repoPath(context, call.input.file_path ?? '');
      if (file && CODE.test(file) && context.exists(file)) writes.push({ kind: 'edit', file, call });
    }
    if (call.name !== 'Bash') continue;
    const { files, restores } = writtenByShell(context, call.input.command ?? '');
    if (restores) writes.pop();
    else if (files.length) writes.push({ kind: 'shell', file: files.join(', '), call });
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
