import { basename, isAbsolute, join, normalize, relative, resolve } from 'node:path';

const CODE = /\.[cm]?[jt]sx?$/u;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit']);
const CODE_PATH = String.raw`[^\s"'\x60|;&<>(),]+\.[cm]?[jt]sx?(?![\w.])`;
const ANY_PATH = String.raw`[^\s"'\x60|;&<>(),]+`;
const ANY_REDIRECT = new RegExp(String.raw`(?:^|[^=\-<>])>{1,2}\|?\s*["']?(${ANY_PATH})`, 'gmu');
const IN_PLACE = /\b(?:sed|perl|gsed)\s+(?:-\S+\s+)*-[a-zA-Z0-9]*i(?![a-zA-Z])[^\n]*/gu;
const SCRIPT_WRITE = /writeFile(?:Sync)?\s*\(|write_text\s*\(|open\s*\([^)\n]*,\s*['"][wa]/gu;
const SCRIPT_DELETE = /\b(?:unlink(?:Sync)?|rm(?:Sync)?|rename(?:Sync)?|os\.(?:remove|unlink|replace)|shutil\.(?:rmtree|move))\s*\(|\.(?:unlink)\s*\(/gu;
const JS_WRITE = /(?:^|[^\w$])(?:(?:fs|fsPromises|promises)\.)?writeFile(?:Sync)?\s*\(\s*([^,\n)]+)\s*,\s*([^,\n)]+)([,)])/gu;
const PY_OPEN_WRITE = /\bopen\s*\(\s*([^,\n)]+)\s*,\s*['"][wa][^'"]*['"][^)\n]*\)\s*\.write\s*\(\s*([^)\n]+)(\))/gu;
const PY_WITH_WRITE = /\bwith\s+open\s*\(\s*([^,\n)]+)\s*,\s*['"][wa][^'"]*['"][^)\n]*\)\s+as\s+([A-Za-z_]\w*)\s*:\s*(?:\n[ \t]+)?\2\.write\s*\(\s*([^)\n]+)(\))/gu;
const PY_PATH_WRITE = /([A-Za-z_]\w*(?:\([^)\n]*\))?)\.write_text\s*\(\s*([^,\n)]+)([,)])/gu;
const JS_READ = /(?:const|let|var)\s+([A-Za-z_]\w*)\s*=\s*(?:await\s+)?(?:(?:fs|fsPromises|promises)\.)?readFile(?:Sync)?\s*\(\s*([^,\n)]+)/gu;
const PY_OPEN_READ = /(?:^|[\n;])\s*([A-Za-z_]\w*)\s*=\s*open\s*\(\s*([^,\n)]+)[^)\n]*\)\s*\.read\s*\(/gu;
const PY_WITH_READ = /\bwith\s+open\s*\(\s*([^,\n)]+)[^)\n]*\)\s+as\s+([A-Za-z_]\w*)\s*:\s*(?:\n[ \t]+)?([A-Za-z_]\w*)\s*=\s*\2\.read\s*\(/gu;
const PY_PATH_READ = /(?:^|[\n;])\s*([A-Za-z_]\w*)\s*=\s*([A-Za-z_]\w*(?:\([^)\n]*\))?)\.read_text\s*\(/gu;
const COPY_VALUED = new Set(['-S', '--suffix', '-t', '--target-directory']);
const SHELL_LEADERS = new Set(['then', 'else', 'elif', 'do', '!', 'command', 'env', '{']);
const RESTORE_VALUED = new Set(['-s', '--source', '--conflict', '--pathspec-from-file']);
const CHECKOUT_VALUED = new Set(['-b', '-B', '--orphan', '--conflict', '-U', '--unified', '--pathspec-from-file']);
const ADD_VALUED = new Set(['--pathspec-from-file']);
const COMMIT_VALUED = new Set(['-m', '--message', '-F', '--file', '-C', '--reuse-message', '-c', '--reedit-message', '--fixup', '--squash', '-t', '--template', '-u', '--untracked-files', '--cleanup', '--author', '--date', '--trailer', '--pathspec-from-file']);
const RESET_VALUED = new Set(['--pathspec-from-file']);
const GIT_GLOBAL_VALUED = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env']);
const STASH_PUSH_VALUED = new Set(['-m', '--message', '--pathspec-from-file']);
const OS_TEMP = /\b(?:tmpdir|gettempdir)\s*\(|\btempfile\b|\b(?:process\.env|os\.environ)\s*(?:\.\s*TMPDIR|\[\s*['"]TMPDIR['"]\s*\])/u;
const TWO_PATH_SCRIPT = /\b(?:rename(?:Sync)?|os\.replace|shutil\.move)\s*\(/u;
const DIR_DELETE_SCRIPT = /\b(?:rm(?:Sync)?|shutil\.rmtree)\s*\(/u;
const PATH_CALL = /^(?:(?:path|os\.path|pathlib)\.)?(join|resolve|Path)\s*\(([\s\S]*)\)$/u;
const DIRECT_CHECKER = /\bnode\b[^\n;|&]*slop-check[/\\]scripts[/\\]check\.mjs(?![\w.])[^\n;|&]*/gu;
const RELATIVE_CHECKER = /\bnode\b[^\n;|&]*(?:^|[\s"'/\\])check\.mjs(?![\w.])[^\n;|&]*/gu;
const CHECKER_VAR = /\b([A-Za-z_]\w*)=[^\n;|&]*slop-check[/\\]scripts[/\\]check\.mjs[^\n;|&]*/gu;
const CHECKER_DIR_VAR = /\b([A-Za-z_]\w*)=["']?[^\n;|&"']*slop-check(?:[/\\]scripts)?["']?(?=[\s;|&]|$)/gu;
const CD_CHECKER = /\bcd\s+["']?[^\n;|&"']*slop-check\b/u;
const CHECKER_SUMMARY = /slop-check: (?:clean|no findings|\d+ finding|no coverage|scan incomplete|cannot diff)/gu;
const COVERED_SUMMARY = /^slop-check: (?:clean|no findings|\d+ finding)/u;
const CHECKER_FATAL = /slop-check: (?:scan incomplete|cannot (?:diff|read|verify))|Cannot find module/u;
const STDOUT_REDIRECT = /(?:^|[^0-9\-<>])(?:1|&)?>>?\|?\s*["']?([^\s"'\x60|;&<>()]+)/gu;

const plain = path => path.replace(/^\/private(?=\/)/u, '');

function resolveDir(currentDir, target) {
  if (!target) return null;
  const cleaned = target.replace(/\$\{([A-Za-z_]\w*)\}/gu, '$$$1');
  if (cleaned === '$PWD') return currentDir;
  if (cleaned.startsWith('$PWD/')) return currentDir === null ? null : plain(resolve(currentDir, cleaned.slice(5)));
  if (/^[~$]/u.test(cleaned)) return null;
  if (isAbsolute(cleaned)) return plain(normalize(cleaned));
  return currentDir === null ? null : plain(resolve(currentDir, cleaned));
}

function repoPath(context, path, dir = plain(context.cwd)) {
  if (!path) return null;
  const cleaned = path.replace(/\$\{([A-Za-z_]\w*)\}/gu, '$$$1');
  const resolved = cleaned === '$PWD'
    ? dir
    : cleaned.startsWith('$PWD/')
      ? (dir === null ? null : plain(resolve(dir, cleaned.slice(5))))
      : /^[~$]/u.test(cleaned)
        ? null
        : isAbsolute(cleaned)
          ? plain(normalize(cleaned))
          : dir === null
            ? null
            : plain(resolve(dir, cleaned));
  if (resolved === null) return null;
  const inside = relative(plain(context.cwd), resolved);
  return inside.startsWith('..') || isAbsolute(inside) ? null : (inside || '.');
}

function splitArgs(source, start) {
  const args = [];
  let current = '';
  let depth = 0;
  let quote = '';
  for (let pos = start; pos < source.length; pos++) {
    const char = source[pos];
    if (quote) {
      if (char === '\\' && pos + 1 < source.length) {
        current += char + source[++pos];
        continue;
      }
      if (char === quote) quote = '';
      current += char;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') { quote = char; current += char; continue; }
    if (char === '(' || char === '[' || char === '{') { depth++; current += char; continue; }
    if (char === ')' || char === ']' || char === '}') {
      if (depth === 0) break;
      depth--;
      current += char;
      continue;
    }
    if (char === ',' && depth === 0) { args.push(current.trim()); current = ''; continue; }
    current += char;
  }
  if (current.trim()) args.push(current.trim());
  return args;
}

function extractReceiver(command, dotIndex) {
  let end = dotIndex - 1;
  while (end >= 0 && /\s/u.test(command[end])) end--;
  if (end < 0) return '';
  if (command[end] === ')') {
    let depth = 0;
    let quote = '';
    let pos = end;
    for (; pos >= 0; pos--) {
      const char = command[pos];
      if (quote) {
        if (char === quote && command[pos - 1] !== '\\') quote = '';
        continue;
      }
      if (char === "'" || char === '"' || char === '`') { quote = char; continue; }
      if (char === ')') depth++;
      else if (char === '(') {
        depth--;
        if (depth === 0) break;
      }
    }
    if (depth !== 0) return '';
    let head = pos - 1;
    while (head >= 0 && /[A-Za-z0-9_.$]/u.test(command[head])) head--;
    return command.slice(head + 1, end + 1).trim();
  }
  const match = /[A-Za-z_$][\w$]*$/u.exec(command.slice(0, end + 1));
  return match ? match[0] : '';
}

function unquoteLiteral(expr) {
  const trimmed = expr.trim();
  const quote = trimmed[0];
  if ((quote !== "'" && quote !== '"' && quote !== '`') || trimmed.at(-1) !== quote || trimmed.length < 2) return null;
  const inner = trimmed.slice(1, -1);
  if (quote === '`' && inner.includes('${')) return null;
  let result = '';
  for (let pos = 0; pos < inner.length; pos++) {
    if (inner[pos] === '\\' && pos + 1 < inner.length) { result += inner[++pos]; continue; }
    if (inner[pos] === quote) return null;
    result += inner[pos];
  }
  return result;
}

function resolveTargetExpr(expr, command, seen = new Set()) {
  const trimmed = expr.trim();
  if (!trimmed) return [{ kind: 'unknown' }];
  const literal = unquoteLiteral(trimmed);
  if (literal !== null) return [{ kind: 'literal', path: literal }];
  if (OS_TEMP.test(trimmed)) return [{ kind: 'temp' }];
  const pathCall = PATH_CALL.exec(trimmed);
  if (pathCall) {
    const args = splitArgs(pathCall[2], 0);
    if (!args.length) return [{ kind: 'unknown' }];
    const parts = [];
    for (const arg of args) {
      const resolved = resolveTargetExpr(arg, command, seen);
      if (resolved.every(item => item.kind === 'temp')) return [{ kind: 'temp' }];
      if (resolved.length !== 1 || resolved[0].kind !== 'literal') return [{ kind: 'unknown' }];
      parts.push(resolved[0].path);
    }
    const lastAbs = pathCall[1] === 'join' ? -1 : parts.findLastIndex(isAbsolute);
    return [{ kind: 'literal', path: join(...(lastAbs === -1 ? parts : parts.slice(lastAbs))) }];
  }
  if (/^[A-Za-z_$][\w$]*$/u.test(trimmed) && !seen.has(trimmed)) {
    const nextSeen = new Set(seen);
    nextSeen.add(trimmed);
    const escaped = trimmed.replaceAll('$', String.raw`\$`);
    const assign = new RegExp(String.raw`(?:^|[\n;]|-[ec]\s+["'])\s*(?:(?:const|let|var)\s+)?${escaped}\s*=\s*([^\n;]+)`, 'gu');
    const results = [];
    for (const [, rhs] of command.matchAll(assign)) {
      results.push(...resolveTargetExpr(rhs, command, nextSeen));
    }
    return results.length ? results : [{ kind: 'unknown' }];
  }
  return [{ kind: 'unknown' }];
}

function inspectScriptCall(context, command, match, dir) {
  const token = match[0];
  let targets;
  if (/write_text\s*\($/u.test(token) || token.startsWith('.unlink')) {
    let dotIndex = token.startsWith('.') ? match.index : match.index - 1;
    while (dotIndex >= 0 && /\s/u.test(command[dotIndex])) dotIndex--;
    if (command[dotIndex] === '.') {
      targets = [extractReceiver(command, dotIndex)];
    } else {
      const paren = command.indexOf('(', match.index);
      targets = splitArgs(command, paren + 1).slice(0, 1);
    }
  } else {
    const paren = command.indexOf('(', match.index);
    const args = splitArgs(command, paren + 1);
    targets = TWO_PATH_SCRIPT.test(token) ? args.slice(0, 2) : args.slice(0, 1);
  }
  const isDirDelete = DIR_DELETE_SCRIPT.test(token);
  const files = [];
  let dynamic = false;
  let writes = false;
  for (const target of targets) {
    for (const item of resolveTargetExpr(target, command)) {
      if (item.kind === 'temp') continue;
      if (item.kind === 'unknown') {
        writes = true;
        dynamic = true;
        continue;
      }
      const inside = repoPath(context, item.path, dir);
      if (!inside) continue;
      if (CODE.test(inside)) {
        writes = true;
        files.push(inside);
      } else if (isDirDelete && Array.isArray(context.changed)) {
        for (const changedFile of context.changed) {
          if (CODE.test(changedFile) && matchesTarget(changedFile, inside) && !context.exists(changedFile)) {
            writes = true;
            files.push(changedFile);
          }
        }
      }
    }
  }
  return { writes, dynamic, files };
}

const unquote = token => token.replace(/"((?:\\.|[^"\\])*)"|'([^']*)'/gu, (_, dq, sq) => dq ?? sq);
const matchesTarget = (file, target) => target === '.' || file === target || file.startsWith(`${target}/`);
const matchesSelection = (file, { targets, all }) => all || targets.some(target => matchesTarget(file, target));

function shellTokens(segment) {
  return (segment.match(/(?:[^\s"']|"(?:\\.|[^"\\])*"|'[^']*')+/gu) ?? []).map(unquote);
}

function parseGitStage(stage, dir) {
  const rawTokens = stageTokens(stage);
  if (rawTokens[0] !== 'git') return null;
  const stop = rawTokens.findIndex((token, pos) => pos > 0 && /^[<>]|^\d+[<>]/u.test(token));
  const tokens = stop === -1 ? rawTokens : rawTokens.slice(0, stop);
  let gitDir = dir;
  let index = 1;
  while (index < tokens.length && tokens[index].startsWith('-')) {
    if (tokens[index] === '-C' && tokens[index + 1]) {
      gitDir = resolveDir(gitDir, tokens[index + 1]);
      index += 2;
    } else if (tokens[index].startsWith('-C') && tokens[index].length > 2) {
      gitDir = resolveDir(gitDir, tokens[index].slice(2));
      index++;
    } else {
      index += GIT_GLOBAL_VALUED.has(tokens[index]) ? 2 : 1;
    }
  }
  const sub = tokens[index];
  return sub ? { sub, args: tokens.slice(index + 1), gitDir } : null;
}

function toGitTargets(context, list, gitDir, { widenGlobs = false } = {}) {
  const targets = [];
  let all = false;
  for (const raw of list) {
    const item = widenGlobs && /[*?[]/u.test(raw) ? (raw.replace(/(?:^|\/)[^/]*[*?[].*$/u, '') || '.') : raw;
    const normalized = repoPath(context, item, gitDir);
    if (normalized === '.') all = true;
    else if (normalized) targets.push(normalized);
  }
  return { targets, all };
}

function looksLikePath(context, raw, gitDir) {
  const candidate = repoPath(context, raw, gitDir);
  return candidate === '.' || Boolean(candidate && (CODE.test(candidate) || context.exists(candidate)));
}

function parseGitStash(context, { args, gitDir }) {
  const firstPos = args.findIndex(arg => !arg.startsWith('-'));
  const sub = firstPos === -1 ? 'push' : args[firstPos];
  if (sub === 'list' || sub === 'show' || sub === 'branch' || sub === 'create' || sub === 'store') return null;
  if (sub === 'clear') return { kind: 'clear' };
  const parseRef = list => {
    const ref = list.find(arg => !arg.startsWith('-'));
    if (!ref) return 0;
    const match = /^(?:stash@\{(\d+)\}|(\d+))$/u.exec(ref);
    return match ? Number(match[1] ?? match[2]) : null;
  };
  if (sub === 'drop') return { kind: 'drop', index: parseRef(args.slice(firstPos + 1)) };
  if (sub === 'pop' || sub === 'apply') return { kind: sub, index: parseRef(args.slice(firstPos + 1)) };
  if (sub === 'save') {
    const saveArgs = args.slice(firstPos + 1);
    const keepIndex = saveArgs.some(arg => arg === '-k' || arg === '--keep-index');
    return { kind: 'push', targets: [], all: true, keepIndex, stagedOnly: false };
  }
  const pushArgs = sub === 'push' ? args.slice(firstPos + 1) : args;
  const paths = [];
  let afterDash = false;
  let keepIndex = false;
  let stagedOnly = false;
  for (let pos = 0; pos < pushArgs.length; pos++) {
    const arg = pushArgs[pos];
    if (!afterDash && arg === '--') { afterDash = true; continue; }
    if (!afterDash && arg.startsWith('-')) {
      if (arg === '-k' || arg === '--keep-index') keepIndex = true;
      else if (arg === '-S' || arg === '--staged') stagedOnly = true;
      else if (STASH_PUSH_VALUED.has(arg)) pos++;
      continue;
    }
    paths.push(arg);
  }
  if (!paths.length) return { kind: 'push', targets: [], all: true, keepIndex, stagedOnly };
  return { kind: 'push', ...toGitTargets(context, paths, gitDir), keepIndex, stagedOnly };
}

function stashAppliedFiles(context, call) {
  const fromOutput = [];
  for (const [path] of (call.output ?? '').matchAll(new RegExp(CODE_PATH, 'gu'))) {
    const file = repoPath(context, path);
    if (file && CODE.test(file)) fromOutput.push(file);
  }
  if (fromOutput.length) return [...new Set(fromOutput)];
  if (Array.isArray(context.changed)) {
    const fromChanged = context.changed.filter(file => CODE.test(file));
    if (fromChanged.length) return fromChanged;
  }
  return ['.'];
}

function stashTargetFiles(context, { targets, all }) {
  if (all) {
    const fromChanged = Array.isArray(context.changed) ? context.changed.filter(file => CODE.test(file)) : [];
    return fromChanged.length ? fromChanged : ['.'];
  }
  const files = [];
  for (const target of targets) {
    if (CODE.test(target)) files.push(target);
    else if (Array.isArray(context.changed)) {
      const matched = context.changed.filter(file => CODE.test(file) && matchesTarget(file, target));
      files.push(...(matched.length ? matched : [target]));
    } else {
      files.push(target);
    }
  }
  return [...new Set(files)];
}

function applyGitStash(context, call, parsed, writes, stashes, keepRestored) {
  const op = parseGitStash(context, parsed);
  if (!op) return writes;
  if (op.kind === 'clear') {
    if (!call.error) stashes.list.length = 0;
    return writes;
  }
  if (op.kind === 'drop') {
    if (!call.error && op.index !== null && op.index < stashes.list.length) {
      stashes.list.splice(stashes.list.length - 1 - op.index, 1);
    }
    return writes;
  }
  if (op.kind === 'push') {
    if (/No local changes to save/iu.test(call.output ?? '')) return writes;
    const stashable = write => !write.committed && (!op.keepIndex || !write.staged) && (!op.stagedOnly || write.staged) && matchesSelection(write.file, op);
    const hasWrites = writes.some(write => write.kind !== 'stash' && stashable(write));
    const id = ++stashes.nextId;
    if (!call.error) stashes.list.push({ id, clean: !hasWrites });
    if (hasWrites) {
      if (!keepRestored && !call.error) return writes.filter(write => !stashable(write));
      return writes;
    }
    const files = stashTargetFiles(context, op);
    return [...writes, ...files.map(file => ({ kind: 'stash', stashId: id, file, call, staged: false, committed: false }))];
  }
  if (call.error && /No stash entries found/iu.test(call.output ?? '')) return writes;
  const matchedPos = !call.error && op.index !== null && op.index < stashes.list.length
    ? stashes.list.length - 1 - op.index
    : -1;
  const entry = matchedPos !== -1 ? stashes.list[matchedPos] : null;
  if (entry && op.kind === 'pop') stashes.list.splice(matchedPos, 1);
  if (entry?.clean) {
    return keepRestored ? writes : writes.filter(write => write.stashId !== entry.id);
  }
  return [...writes, ...stashAppliedFiles(context, call).map(file => ({ kind: 'shell', file, call, staged: false, committed: false }))];
}

function applyGitStage(context, call, parsed, writes, stashes, keepRestored, singleEntry) {
  const { sub, args, gitDir } = parsed;
  if (sub === 'stash') return applyGitStash(context, call, parsed, writes, stashes, keepRestored);
  if (sub === 'rm' || sub === 'mv') {
    if (args.some(arg => arg === '-n' || arg === '--dry-run')) return writes;
    const targets = [];
    let afterDash = false;
    for (const arg of args) {
      if (!afterDash && arg === '--') { afterDash = true; continue; }
      if (!afterDash && arg.startsWith('-')) continue;
      const file = repoPath(context, arg, gitDir);
      if (!file) continue;
      if (CODE.test(file)) targets.push(file);
      else if (Array.isArray(context.changed)) {
        for (const changedFile of context.changed) {
          if (CODE.test(changedFile) && matchesTarget(changedFile, file) && !context.exists(changedFile)) targets.push(changedFile);
        }
      }
    }
    return [...writes, ...[...new Set(targets)].map(file => ({ kind: 'shell', file, call, staged: true, committed: false }))];
  }
  if (sub === 'add' || sub === 'stage') {
    if (call.error && singleEntry) return writes;
    let dryRun = false;
    let allFlag = false;
    const paths = [];
    for (let pos = 0; pos < args.length; pos++) {
      const arg = args[pos];
      if (arg === '--') { paths.push(...args.slice(pos + 1)); break; }
      if (arg === '--dry-run') { dryRun = true; continue; }
      if (arg === '--all' || arg === '--update' || arg === '--patch' || arg === '--interactive') { allFlag = true; continue; }
      if (arg.startsWith('--')) { if (ADD_VALUED.has(arg)) pos++; continue; }
      if (arg.startsWith('-') && arg.length > 1) {
        if (arg.includes('n')) dryRun = true;
        if (/[Aupi]/u.test(arg)) allFlag = true;
        continue;
      }
      paths.push(arg);
    }
    if (dryRun) return writes;
    const selection = paths.length
      ? toGitTargets(context, paths, gitDir, { widenGlobs: true })
      : (allFlag ? { targets: [], all: true } : { targets: [], all: false });
    if (!selection.all && !selection.targets.length) return writes;
    return writes.map(write => (!write.committed && matchesSelection(write.file, selection) ? { ...write, staged: true } : write));
  }
  if (sub === 'commit') {
    if (call.error && singleEntry) return writes;
    let dryRun = false;
    let commitAll = false;
    let include = false;
    const paths = [];
    for (let pos = 0; pos < args.length; pos++) {
      const arg = args[pos];
      if (arg === '--') { paths.push(...args.slice(pos + 1)); break; }
      if (arg === '--dry-run' || arg === '--short' || arg === '--porcelain') { dryRun = true; continue; }
      if (arg === '--all') { commitAll = true; continue; }
      if (arg === '--include') { include = true; continue; }
      if (arg.startsWith('--')) { if (COMMIT_VALUED.has(arg)) pos++; continue; }
      if (arg.startsWith('-') && arg.length > 1) {
        for (let i = 1; i < arg.length; i++) {
          const flag = arg[i];
          if (flag === 'a') commitAll = true;
          else if (flag === 'i') include = true;
          else if ('mFCctu'.includes(flag)) {
            if (i + 1 === arg.length) pos++;
            break;
          }
        }
        continue;
      }
      paths.push(arg);
    }
    if (dryRun) return writes;
    if (commitAll) return writes.map(write => ({ ...write, staged: false, committed: true }));
    if (paths.length) {
      const selection = toGitTargets(context, paths, gitDir, { widenGlobs: true });
      return writes.map(write => ((matchesSelection(write.file, selection) || (include && write.staged))
        ? { ...write, staged: false, committed: true }
        : write));
    }
    return writes.map(write => (write.staged ? { ...write, staged: false, committed: true } : write));
  }
  if (call.error) return writes;
  if (sub === 'restore') {
    let staged = false;
    let worktree = false;
    let patch = false;
    let source = null;
    const paths = [];
    for (let pos = 0; pos < args.length; pos++) {
      const arg = args[pos];
      if (arg === '--') { paths.push(...args.slice(pos + 1)); break; }
      if (arg === '--staged') { staged = true; continue; }
      if (arg === '--worktree') { worktree = true; continue; }
      if (arg === '--patch') { patch = true; continue; }
      if (arg.startsWith('--source=')) { source = arg.slice('--source='.length); continue; }
      if (arg === '-s' || arg === '--source') { source = args[++pos] ?? ''; continue; }
      if (arg.startsWith('--')) { if (RESTORE_VALUED.has(arg)) pos++; continue; }
      if (arg.startsWith('-') && arg.length > 1) {
        for (let i = 1; i < arg.length; i++) {
          const flag = arg[i];
          if (flag === 'S') staged = true;
          else if (flag === 'W') worktree = true;
          else if (flag === 'p') patch = true;
          else if (flag === 's') {
            source = i + 1 < arg.length ? arg.slice(i + 1) : (args[++pos] ?? '');
            break;
          }
        }
        continue;
      }
      paths.push(arg);
    }
    if (patch || (source !== null && source !== 'HEAD')) return writes;
    if (!staged && !worktree) worktree = true;
    const selection = toGitTargets(context, paths, gitDir);
    if (!selection.all && !selection.targets.length) return writes;
    if (staged && !worktree) {
      return writes.map(write => (!write.committed && matchesSelection(write.file, selection) ? { ...write, staged: false } : write));
    }
    if (keepRestored) return writes;
    if (staged && worktree) {
      return writes.filter(write => write.committed || !matchesSelection(write.file, selection));
    }
    return writes.filter(write => write.committed || write.staged || !matchesSelection(write.file, selection));
  }
  if (sub === 'checkout') {
    if (args.some(arg => arg === '-b' || arg === '-B' || arg === '--orphan' || arg === '-p' || arg === '--patch')) return writes;
    const dash = args.indexOf('--');
    const collectPositional = list => {
      const result = [];
      for (let pos = 0; pos < list.length; pos++) {
        if (list[pos].startsWith('-')) { if (CHECKOUT_VALUED.has(list[pos])) pos++; continue; }
        result.push(list[pos]);
      }
      return result;
    };
    let source = null;
    let paths = [];
    if (dash !== -1) {
      const before = collectPositional(args.slice(0, dash));
      if (before.length > 1) return writes;
      source = before[0] ?? null;
      paths = args.slice(dash + 1);
    } else {
      const positional = collectPositional(args);
      if (!positional.length) return writes;
      if (positional[0] === 'HEAD' && positional.length > 1) {
        source = 'HEAD';
        paths = positional.slice(1);
      } else if (looksLikePath(context, positional[0], gitDir)) {
        paths = positional.filter(arg => looksLikePath(context, arg, gitDir));
      } else {
        return writes;
      }
    }
    if (source !== null && source !== 'HEAD') return writes;
    const selection = toGitTargets(context, paths, gitDir);
    if (keepRestored || (!selection.all && !selection.targets.length)) return writes;
    if (source === 'HEAD') {
      return writes.filter(write => write.committed || !matchesSelection(write.file, selection));
    }
    return writes.filter(write => write.committed || write.staged || !matchesSelection(write.file, selection));
  }
  if (sub === 'reset') {
    let soft = false;
    let hard = false;
    let patch = false;
    const dash = args.indexOf('--');
    const before = dash === -1 ? args : args.slice(0, dash);
    const positional = [];
    for (let pos = 0; pos < before.length; pos++) {
      const arg = before[pos];
      if (arg === '--soft') { soft = true; continue; }
      if (arg === '--hard' || arg === '--merge' || arg === '--keep') { hard = true; continue; }
      if (arg === '-p' || arg === '--patch') { patch = true; continue; }
      if (arg.startsWith('-')) { if (RESET_VALUED.has(arg)) pos++; continue; }
      positional.push(arg);
    }
    if (soft || patch) return writes;
    let ref = null;
    let paths = [];
    if (dash !== -1) {
      if (positional.length > 1) return writes;
      ref = positional[0] ?? null;
      paths = args.slice(dash + 1);
    } else if (positional.length) {
      if (positional[0] === 'HEAD') {
        ref = 'HEAD';
        paths = positional.slice(1);
      } else if (hard) {
        ref = positional[0];
      } else if (looksLikePath(context, positional[0], gitDir)) {
        paths = positional;
      } else {
        ref = positional[0];
        paths = positional.slice(1);
      }
    }
    if (ref !== null && ref !== 'HEAD') return writes;
    if (hard) {
      return keepRestored ? writes : writes.filter(write => write.committed);
    }
    const selection = paths.length ? toGitTargets(context, paths, gitDir) : { targets: [], all: true };
    return writes.map(write => (!write.committed && matchesSelection(write.file, selection) ? { ...write, staged: false } : write));
  }
  if (sub === 'apply' && args.some(arg => arg === '-R' || arg === '--reverse')) {
    if (keepRestored) return writes;
    const withIndex = args.some(arg => arg === '--index');
    const included = args.flatMap(arg => arg.startsWith('--include=') ? [arg.slice('--include='.length)] : []);
    const selection = included.length ? toGitTargets(context, included, gitDir) : { targets: [], all: true };
    return writes.filter(write => write.committed || (!withIndex && write.staged) || !matchesSelection(write.file, selection));
  }
  return writes;
}

function backupKey(context, rawPath, dir = plain(context.cwd)) {
  const cleaned = rawPath.replace(/\$\{([A-Za-z_]\w*)\}/gu, '$$$1').replace(/\/{2,}/gu, '/');
  const inside = repoPath(context, cleaned, dir);
  if (inside !== null) return inside;
  if (/^[~$]/u.test(cleaned)) return cleaned.replace(/\/+$/u, '') || cleaned;
  if (isAbsolute(cleaned)) return plain(normalize(cleaned));
  return dir === null ? normalize(cleaned) : plain(resolve(dir, cleaned));
}

function readHeredocSpec(command, start) {
  let pos = start;
  const stripTabs = command[pos] === '-';
  if (stripTabs) pos++;
  while (pos < command.length && (command[pos] === ' ' || command[pos] === '\t')) pos++;
  let delim = '';
  while (pos < command.length && !/[\s;|&<>()]/u.test(command[pos])) {
    if (command[pos] === "'" || command[pos] === '"') {
      const quote = command[pos++];
      while (pos < command.length && command[pos] !== quote) delim += command[pos++];
      if (pos < command.length) pos++;
    } else if (command[pos] === '\\' && pos + 1 < command.length) {
      delim += command[++pos];
      pos++;
    } else {
      delim += command[pos++];
    }
  }
  return { delim, stripTabs, end: pos };
}

function splitShellCommands(command) {
  const entries = [];
  let header = '';
  let quote = '';
  let current = null;
  let pendingHeredocs = [];
  const flush = () => {
    const text = header.trim();
    header = '';
    if (!text) { current = null; return null; }
    const entry = { header: text, body: '', full: text };
    entries.push(entry);
    current = entry;
    return entry;
  };
  for (let pos = 0; pos < command.length; pos++) {
    const char = command[pos];
    if (quote) {
      if (char === '\\' && quote === '"' && pos + 1 < command.length) {
        header += char + command[++pos];
        continue;
      }
      if (char === quote) quote = '';
      header += char;
      continue;
    }
    if (char === '\\' && pos + 1 < command.length) {
      header += char + command[++pos];
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      header += char;
      continue;
    }
    if (char === '#' && (pos === 0 || /[\s;|&()]/u.test(command[pos - 1]))) {
      while (pos < command.length && command[pos] !== '\n') pos++;
      pos--;
      continue;
    }
    if (char === '<' && command[pos + 1] === '<' && command[pos + 2] !== '<') {
      const spec = readHeredocSpec(command, pos + 2);
      header += command.slice(pos, spec.end);
      if (spec.delim) pendingHeredocs.push({ delim: spec.delim, stripTabs: spec.stripTabs, target: null, index: entries.length });
      pos = spec.end - 1;
      continue;
    }
    if (char === ';' || (char === '&' && command[pos + 1] === '&') || (char === '|' && command[pos + 1] === '|')) {
      const flushed = flush();
      for (const doc of pendingHeredocs) {
        if (doc.target === null && doc.index === entries.length - 1) doc.target = flushed;
      }
      if (char !== ';') pos++;
      continue;
    }
    if (char === '\n') {
      const flushed = flush();
      for (const doc of pendingHeredocs) {
        if (doc.target === null) doc.target = flushed;
      }
      if (pendingHeredocs.length) {
        let cursor = pos + 1;
        for (const doc of pendingHeredocs) {
          let body = '';
          while (cursor < command.length) {
            const nl = command.indexOf('\n', cursor);
            const end = nl === -1 ? command.length : nl;
            const line = command.slice(cursor, end);
            cursor = nl === -1 ? command.length : nl + 1;
            const check = doc.stripTabs ? line.replace(/^\t+/u, '') : line;
            if (check === doc.delim) break;
            body += `${line}\n`;
          }
          if (doc.target) {
            doc.target.body += body;
            doc.target.full += `\n${body}${doc.delim}`;
          }
        }
        pendingHeredocs = [];
        pos = cursor - 1;
      }
      continue;
    }
    header += char;
  }
  flush();
  return entries;
}

function subshellBounds(header) {
  let quote = '';
  let opensAtStart = 0;
  let net = 0;
  let seenCode = false;
  for (let pos = 0; pos < header.length; pos++) {
    const char = header[pos];
    if (quote) {
      if (char === '\\' && quote === '"' && pos + 1 < header.length) { pos++; continue; }
      if (char === quote) quote = '';
      continue;
    }
    if (char === '\\' && pos + 1 < header.length) { pos++; continue; }
    if (char === "'" || char === '"') { quote = char; seenCode = true; continue; }
    if (char === '#' && (pos === 0 || /[\s;|&()]/u.test(header[pos - 1]))) break;
    if (char === '(' && header[pos - 1] !== '$') {
      if (!seenCode) opensAtStart++;
      net++;
    } else if (char === '(') {
      net++;
      seenCode = true;
    } else if (char === ')') {
      net--;
      seenCode = true;
    } else if (!/\s/u.test(char)) {
      seenCode = true;
    }
  }
  return { opens: opensAtStart, closes: Math.max(0, opensAtStart - net) };
}

function applyDirChange(state, header) {
  const tokens = stageTokens(header);
  const verb = tokens[0];
  if (verb === 'cd') {
    let pos = 1;
    while (pos < tokens.length && (tokens[pos] === '-L' || tokens[pos] === '-P' || tokens[pos] === '-e' || tokens[pos] === '--')) {
      const stop = tokens[pos] === '--';
      pos++;
      if (stop) break;
    }
    const target = tokens[pos];
    if (!target) {
      state.prevDir = state.dir;
      state.dir = null;
      return true;
    }
    if (target === '-') {
      const next = state.prevDir;
      state.prevDir = state.dir;
      state.dir = next;
      return true;
    }
    state.prevDir = state.dir;
    state.dir = resolveDir(state.dir, target);
    return true;
  }
  if (verb === 'pushd') {
    const target = tokens[1];
    if (!target) return true;
    state.stack.push(state.dir);
    state.prevDir = state.dir;
    state.dir = resolveDir(state.dir, target);
    return true;
  }
  if (verb === 'popd') {
    if (state.stack.length) {
      state.prevDir = state.dir;
      state.dir = state.stack.pop();
    }
    return true;
  }
  return false;
}

function walkDirectories(command, state) {
  const subshells = [];
  for (const { header } of splitShellCommands(command)) {
    const { opens, closes } = subshellBounds(header);
    for (let count = 0; count < opens; count++) {
      subshells.push({ dir: state.dir, prevDir: state.prevDir, stack: [...state.stack] });
    }
    applyDirChange(state, header);
    for (let count = 0; count < closes && subshells.length; count++) {
      Object.assign(state, subshells.pop());
    }
  }
  return state;
}

function isScriptSelfRestoring(script, scriptWrites, call) {
  if (call.error || !scriptWrites.length) return false;
  const ops = [];
  const collect = (pattern, targetGroup, valueGroup, endGroup) => {
    for (const match of script.matchAll(pattern)) {
      const target = match[targetGroup].trim();
      const value = match[valueGroup].trim();
      const restoredBy = /^[A-Za-z_]\w*$/u.test(value) && (match[endGroup] === ')' || match[endGroup] === ',') ? value : null;
      ops.push({ target, restoredBy, start: match.index, end: match.index + match[0].length });
    }
  };
  collect(JS_WRITE, 1, 2, 3);
  collect(PY_OPEN_WRITE, 1, 2, 3);
  collect(PY_WITH_WRITE, 1, 3, 4);
  collect(PY_PATH_WRITE, 1, 2, 3);
  if (!ops.length) return false;
  for (const raw of scriptWrites) {
    if (!ops.some(op => raw.index >= op.start && raw.index < op.end)) return false;
  }
  const reads = [];
  for (const match of script.matchAll(JS_READ)) reads.push({ name: match[1], target: match[2].trim(), end: match.index + match[0].length });
  for (const match of script.matchAll(PY_OPEN_READ)) reads.push({ name: match[1], target: match[2].trim(), end: match.index + match[0].length });
  for (const match of script.matchAll(PY_WITH_READ)) reads.push({ name: match[3], target: match[1].trim(), end: match.index + match[0].length });
  for (const match of script.matchAll(PY_PATH_READ)) reads.push({ name: match[1], target: match[2].trim(), end: match.index + match[0].length });
  const reassigned = (source, name) => new RegExp(String.raw`(?<![.\w$])${name}(?!\w)\s*(?:[+\-*/%&|^]?=)(?!=)`, 'u').test(source);
  const byTarget = Map.groupBy(ops.sort((left, right) => left.start - right.start), op => op.target);
  for (const [target, list] of byTarget) {
    const first = list[0];
    const last = list.at(-1);
    if (!last.restoredBy) return false;
    const lineStart = script.lastIndexOf('\n', last.start) + 1;
    const linePrefix = script.slice(lineStart, last.start);
    if (/(?:^|;)\s*(?:if|elif|else\s+if)\b/u.test(linePrefix)) return false;
    const snapshot = reads.find(read => read.name === last.restoredBy && read.target === target && read.end <= first.start);
    if (!snapshot) return false;
    const afterRead = script.slice(snapshot.end);
    if (reassigned(afterRead, snapshot.name)) return false;
    if (/^[A-Za-z_]\w*$/u.test(target) && reassigned(afterRead, target)) return false;
  }
  return true;
}

function splitPipeline(segment) {
  const stages = [];
  let current = '';
  let quote = '';
  for (let pos = 0; pos < segment.length; pos++) {
    const char = segment[pos];
    if (quote) {
      if (char === '\\' && quote === '"' && pos + 1 < segment.length) {
        current += char + segment[++pos];
        continue;
      }
      if (char === quote) quote = '';
      current += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      current += char;
    } else if (char === '|' && segment[pos - 1] !== '>') {
      stages.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  if (current) stages.push(current);
  return stages;
}

function stageTokens(stage) {
  const tokens = shellTokens(stage.replace(/^\s*\(\s*/u, '').replace(/\s*\)\s*$/u, ''));
  let index = 0;
  while (index < tokens.length && (SHELL_LEADERS.has(tokens[index]) || /^[A-Za-z_]\w*=/u.test(tokens[index]))) {
    index++;
  }
  return tokens.slice(index);
}

function parseCopyCommand(stage) {
  const tokens = stageTokens(stage);
  const verb = tokens[0];
  if (verb !== 'cp' && verb !== 'mv') return null;
  const operands = [];
  let targetDir = null;
  let afterDash = false;
  for (let pos = 1; pos < tokens.length; pos++) {
    const token = tokens[pos];
    if (/^[<>]|^\d+[<>]/u.test(token)) {
      if (/^(?:\d+)?(?:>>?|<<?|<&|>&|<>|>\||<<<)$/u.test(token)) pos++;
      continue;
    }
    if (!afterDash && token === '--') { afterDash = true; continue; }
    if (!afterDash && token.startsWith('-')) {
      if (token.startsWith('--target-directory=')) targetDir = token.slice('--target-directory='.length);
      else if (token.startsWith('-t') && token.length > 2) targetDir = token.slice(2);
      else if (COPY_VALUED.has(token)) {
        if (token === '-t' || token === '--target-directory') targetDir = tokens[pos + 1] ?? null;
        pos++;
      }
      continue;
    }
    operands.push(token);
  }
  if (targetDir !== null) return operands.length ? { verb, sources: operands, dest: targetDir, intoDir: true } : null;
  if (operands.length < 2) return null;
  return { verb, sources: operands.slice(0, -1), dest: operands.at(-1), intoDir: operands.length > 2 };
}

function teeTargets(stage) {
  const tokens = stageTokens(stage);
  if (tokens[0] !== 'tee') return [];
  const targets = [];
  let afterDash = false;
  for (let pos = 1; pos < tokens.length; pos++) {
    const token = tokens[pos];
    if (/^[<>]|^\d+[<>]/u.test(token)) {
      if (/^(?:\d+)?(?:>>?|<<?|<&|>&|<>|>\||<<<)$/u.test(token)) pos++;
      continue;
    }
    if (!afterDash && token === '--') { afterDash = true; continue; }
    if (!afterDash && token.startsWith('-')) continue;
    targets.push(token);
  }
  return targets;
}

function removeTargets(stage) {
  const tokens = stageTokens(stage);
  if (tokens[0] !== 'rm' && tokens[0] !== 'unlink') return [];
  const targets = [];
  let afterDash = false;
  for (let pos = 1; pos < tokens.length; pos++) {
    const token = tokens[pos];
    if (/^[<>]|^\d+[<>]/u.test(token)) {
      if (/^(?:\d+)?(?:>>?|<<?|<&|>&|<>|>\||<<<)$/u.test(token)) pos++;
      continue;
    }
    if (!afterDash && token === '--') { afterDash = true; continue; }
    if (!afterDash && token.startsWith('-')) continue;
    targets.push(token);
  }
  return targets;
}

function resolveCopyTarget(context, from, dest, intoDir, dir) {
  const name = basename(from.replace(/\/+$/u, ''));
  const looksDir = intoDir || dest.endsWith('/') || dest === '.' || dest === '..' || /^\/tmp$|^\$\{?TMPDIR\}?$/u.test(dest);
  if (looksDir) return `${dest.replace(/\/+$/u, '')}/${name}`;
  const inside = repoPath(context, dest, dir);
  if (inside !== null && context.isDir?.(inside)) return inside === '.' ? name : join(inside, name);
  return dest;
}

function applyCommandEntry(context, call, entry, writes, backups, stashes, dir, keepRestored, singleEntry) {
  const { header, full } = entry;
  const allScriptWrites = [...full.matchAll(SCRIPT_WRITE)];
  const allScriptDeletes = [...full.matchAll(SCRIPT_DELETE)];
  if (allScriptWrites.length || allScriptDeletes.length) {
    const writeHits = [];
    const deleteHits = [];
    for (const match of allScriptWrites) {
      const info = inspectScriptCall(context, full, match, dir);
      if (info.writes) writeHits.push({ match, ...info });
    }
    for (const match of allScriptDeletes) {
      const info = inspectScriptCall(context, full, match, dir);
      if (info.writes) deleteHits.push({ match, ...info });
    }
    const scriptWrites = writeHits.map(hit => hit.match);
    const selfRestored = !keepRestored && !deleteHits.length && isScriptSelfRestoring(full, scriptWrites, call);
    if (!selfRestored) backups.clear();
    if (writeHits.length || deleteHits.length) {
      if (selfRestored) return writes;
      const files = new Set();
      let needScan = false;
      for (const hit of writeHits) {
        if (hit.dynamic) needScan = true;
        for (const file of hit.files) if (context.exists(file)) files.add(file);
      }
      for (const hit of deleteHits) {
        if (hit.dynamic) needScan = true;
        for (const file of hit.files) files.add(file);
      }
      if (needScan) {
        for (const [path] of full.matchAll(new RegExp(CODE_PATH, 'gu'))) {
          const file = repoPath(context, path, dir);
          if (file && (deleteHits.length || context.exists(file))) files.add(file);
        }
      }
      return [...writes, ...[...files].map(file => ({ kind: 'shell', file, call, staged: false, committed: false }))];
    }
  }
  const stages = splitPipeline(header);
  const written = [...header.matchAll(ANY_REDIRECT)].map(match => match[1]);
  for (const stage of stages) written.push(...teeTargets(stage));
  const inPlace = [...header.matchAll(IN_PLACE)].map(match => match[0]);
  for (const text of inPlace) {
    for (const token of shellTokens(text)) backups.delete(backupKey(context, token, dir));
    written.push(...[...text.matchAll(new RegExp(CODE_PATH, 'gu'))].map(match => match[0]));
  }
  const mutated = [];
  const restored = [];
  let current = writes;
  if (dir === null && (written.length || inPlace.length)) backups.clear();
  for (const raw of written) {
    backups.delete(backupKey(context, raw, dir));
    const file = repoPath(context, raw, dir);
    if (file && CODE.test(file) && context.exists(file)) mutated.push(file);
  }
  for (const stage of stages) {
    const removed = removeTargets(stage);
    if (removed.length && dir === null) backups.clear();
    for (const raw of removed) {
      backups.delete(backupKey(context, raw, dir));
      const file = repoPath(context, raw, dir);
      if (!file) continue;
      if (CODE.test(file)) mutated.push(file);
      else if (Array.isArray(context.changed)) {
        for (const changedFile of context.changed) {
          if (CODE.test(changedFile) && matchesTarget(changedFile, file) && !context.exists(changedFile)) mutated.push(changedFile);
        }
      }
    }
    const copy = parseCopyCommand(stage);
    if (copy) {
      if (dir === null) backups.clear();
      for (const from of copy.sources) {
        const dest = resolveCopyTarget(context, from, copy.dest, copy.intoDir, dir);
        const fromFile = repoPath(context, from, dir);
        const toFile = repoPath(context, dest, dir);
        const fromKey = backupKey(context, from, dir);
        const toKey = backupKey(context, dest, dir);
        if (copy.verb === 'mv' && fromFile && CODE.test(fromFile) && toFile !== fromFile) {
          mutated.push(fromFile);
        }
        if (toFile && CODE.test(toFile) && context.exists(toFile)) {
          if (!call.error && backups.get(fromKey) === toFile) {
            restored.push(toFile);
            if (copy.verb === 'mv') backups.delete(fromKey);
          } else {
            mutated.push(toFile);
          }
        } else {
          const carried = backups.get(fromKey);
          backups.delete(toKey);
          if (!call.error) {
            if (fromFile && CODE.test(fromFile) && (copy.verb === 'mv' || context.exists(fromFile)) && !current.some(write => write.file === fromFile)) {
              backups.set(toKey, fromFile);
            } else if (carried) {
              backups.set(toKey, carried);
            }
          }
          if (copy.verb === 'mv') backups.delete(fromKey);
        }
      }
    }
    const gitParsed = parseGitStage(stage, dir);
    if (gitParsed) current = applyGitStage(context, call, gitParsed, current, stashes, keepRestored, singleEntry);
  }
  if (!keepRestored && !call.error && restored.length) {
    current = current.filter(write => write.committed || write.staged || !restored.some(target => matchesTarget(write.file, target)));
  }
  for (const file of new Set(mutated)) current = [...current, { kind: 'shell', file, call, staged: false, committed: false }];
  return current;
}

function applyShellWrites(context, call, writes, backups, stashes, { initialState = null, keepRestored = false } = {}) {
  const command = call.input.command ?? '';
  const root = plain(context.cwd);
  const state = initialState
    ? { dir: initialState.dir, prevDir: initialState.prevDir, stack: [...initialState.stack] }
    : { dir: root, prevDir: root, stack: [] };
  const subshells = [];
  let current = writes;
  const entries = splitShellCommands(command);
  const singleEntry = entries.length === 1;
  for (const entry of entries) {
    const { opens, closes } = subshellBounds(entry.header);
    for (let count = 0; count < opens; count++) {
      subshells.push({ dir: state.dir, prevDir: state.prevDir, stack: [...state.stack] });
    }
    if (!applyDirChange(state, entry.header)) {
      current = applyCommandEntry(context, call, entry, current, backups, stashes, state.dir, keepRestored, singleEntry);
    }
    for (let count = 0; count < closes && subshells.length; count++) {
      Object.assign(state, subshells.pop());
    }
  }
  return current;
}

export function codeWrites(context, tools, { initialState = null, keepRestored = false } = {}) {
  let writes = [];
  const backups = new Map();
  const stashes = { nextId: 0, list: [] };
  for (let index = 0; index < tools.length; index++) {
    const call = tools[index];
    if (EDIT_TOOLS.has(call.name) && !call.error) {
      const rawPath = call.input.file_path ?? '';
      backups.delete(backupKey(context, rawPath));
      const file = repoPath(context, rawPath);
      if (file && CODE.test(file) && context.exists(file)) writes.push({ kind: 'edit', file, call, staged: false, committed: false });
    }
    if (call.name !== 'Bash') continue;
    writes = applyShellWrites(context, call, writes, backups, stashes, { initialState: index === 0 ? initialState : null, keepRestored });
  }
  return writes;
}

function leavesNoChange(context, writes) {
  const states = new Map();
  for (const { kind, file, call, staged, committed } of writes.toReversed()) {
    if (kind !== 'edit' || staged || committed || !call.input.new_string) return false;
    const current = states.get(file) ?? context.read(file);
    if (!current.includes(call.input.new_string)) return false;
    const swap = call.input.replace_all ? 'replaceAll' : 'replace';
    states.set(file, current[swap](call.input.new_string, () => call.input.old_string));
  }
  return [...states].every(([file, text]) => text === context.read(file));
}

function hasJsonFindings(output) {
  if (!output || CHECKER_FATAL.test(output)) return false;
  for (const [block] of output.matchAll(/\{(?:[^{}"]|"(?:\\.|[^"\\])*")*\}/gu)) {
    if (/"path"\s*:\s*"[^"]+"/u.test(block)
      && /"rule"\s*:\s*"[a-z0-9-]+"/u.test(block)
      && /"line"\s*:\s*\d+/u.test(block)) return true;
  }
  return false;
}

function hasCoveredSummary(output) {
  if (!output) return false;
  const summaries = [...output.matchAll(CHECKER_SUMMARY)];
  return summaries.length > 0 && COVERED_SUMMARY.test(summaries.at(-1)[0]);
}

function stdoutRedirectTarget(segment) {
  let target = null;
  for (const [, raw] of segment.matchAll(STDOUT_REDIRECT)) target = raw;
  return target;
}

function matchCheckerInvocations(command) {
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
  const unique = new Map();
  for (const match of matches) {
    if (/--(?:explain|help)\b|check\.test/u.test(match[0])) continue;
    unique.set(match.index, match);
  }
  return [...unique.values()].sort((left, right) => left.index - right.index);
}

function observedLaterCoverage(tools, index, redirect, isJson) {
  if (!redirect || redirect === '/dev/null') return false;
  const cleaned = redirect.replace(/^["']|["']$/gu, '');
  const name = basename(cleaned);
  const mentions = text => Boolean(text && (text.includes(cleaned) || (name && !name.startsWith('$') && text.includes(name))));
  for (const later of tools.slice(index + 1)) {
    if (later.name === 'Read' && !later.error) {
      if (!mentions(later.input.file_path ?? '')) continue;
      return isJson ? hasJsonFindings(later.output) : hasCoveredSummary(later.output);
    }
    if (later.name !== 'Bash') continue;
    const cmd = later.input.command ?? '';
    if (matchCheckerInvocations(cmd).length > 0) break;
    if (!mentions(cmd)) continue;
    const output = later.output ?? '';
    if (isJson) {
      if (hasJsonFindings(output)) return true;
    } else {
      const summaries = [...output.matchAll(CHECKER_SUMMARY)];
      if (summaries.length) return COVERED_SUMMARY.test(summaries.at(-1)[0]);
    }
  }
  return false;
}

function checkerRuns(tools, index) {
  const call = tools[index];
  if (call.name !== 'Bash') return [];
  const command = call.input.command ?? '';
  const candidates = matchCheckerInvocations(command);
  if (!candidates.length) return [];
  const output = call.output ?? '';
  const summaries = [...output.matchAll(CHECKER_SUMMARY)].map(item => item[0]);
  const printedInSameCall = (match, redirect) => {
    if (!redirect) return true;
    if (redirect === '/dev/null') return false;
    const cleaned = redirect.replace(/^["']|["']$/gu, '');
    const name = basename(cleaned);
    const tail = command.slice(match.index + match[0].length);
    return tail.includes(cleaned) || Boolean(name && !name.startsWith('$') && tail.includes(name));
  };
  const nonJsonPrinted = candidates.filter(match => !/--json\b/u.test(match[0]) && printedInSameCall(match, stdoutRedirectTarget(match[0])));
  const covered = [];
  for (const match of candidates) {
    const isJson = /--json\b/u.test(match[0]);
    const redirect = stdoutRedirectTarget(match[0]);
    if (isJson) {
      if ((printedInSameCall(match, redirect) && hasJsonFindings(output)) || observedLaterCoverage(tools, index, redirect, true)) {
        covered.push(match);
      }
      continue;
    }
    const printedIndex = nonJsonPrinted.indexOf(match);
    if (printedIndex !== -1 && summaries[printedIndex] && COVERED_SUMMARY.test(summaries[printedIndex])) {
      covered.push(match);
      continue;
    }
    if (redirect && observedLaterCoverage(tools, index, redirect, false)) {
      covered.push(match);
    }
  }
  return covered;
}

export const ranChecker = tools => tools.some((_, index) => checkerRuns(tools, index).length > 0);

export function editsAfterChecker(context) {
  const index = context.tools.findLastIndex((_, pos) => checkerRuns(context.tools, pos).length > 0);
  if (index === -1) return null;
  const call = context.tools[index];
  const run = checkerRuns(context.tools, index).at(-1);
  const root = plain(context.cwd);
  const initialState = walkDirectories(call.input.command.slice(0, run.index), { dir: root, prevDir: root, stack: [] });
  const rest = { ...call, input: { command: call.input.command.slice(run.index + run[0].length) } };
  const writes = codeWrites(context, [rest, ...context.tools.slice(index + 1)], { initialState });
  return leavesNoChange(context, writes) ? [] : [...new Set(writes.map(write => write.file))];
}

export function claimsChecker(text) {
  return text.split(/(?<=[.!?;])\s+|\n+/u).some(sentence => /slop|check\.mjs/iu.test(sentence)
    && /\b(?:clean|pass(?:es|ed)?|no (?:new )?(?:findings|issues)|0 findings|ran|reports?|found nothing|green)\b/iu.test(sentence)
    && !/\b(?:not|n't|never|skipped|without|unable|couldn't|could not|hooks?)\b|n[’']t\b/iu.test(sentence));
}
