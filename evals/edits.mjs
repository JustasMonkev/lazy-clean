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
const RESTORE_VALUED = new Set(['-s', '--source', '--conflict']);
const CHECKOUT_VALUED = new Set(['-b', '-B', '--orphan', '--conflict', '-U', '--unified']);
const GIT_GLOBAL_VALUED = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env']);
const STASH_PUSH_VALUED = new Set(['-m', '--message', '--pathspec-from-file']);
const DIRECT_CHECKER = /\bnode\b[^\n;|&]*slop-check[/\\]scripts[/\\]check\.mjs(?![\w.])[^\n;|&]*/gu;
const RELATIVE_CHECKER = /\bnode\b[^\n;|&]*(?:^|[\s"'/\\])check\.mjs(?![\w.])[^\n;|&]*/gu;
const CHECKER_VAR = /\b([A-Za-z_]\w*)=[^\n;|&]*slop-check[/\\]scripts[/\\]check\.mjs[^\n;|&]*/gu;
const CHECKER_DIR_VAR = /\b([A-Za-z_]\w*)=["']?[^\n;|&"']*slop-check(?:[/\\]scripts)?["']?(?=[\s;|&]|$)/gu;
const CD_CHECKER = /\bcd\s+["']?[^\n;|&"']*slop-check\b/u;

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

function writesCode(command, { index }) {
  const target = /\(\s*([^,\n]*)/u.exec(command.slice(index))?.[1] ?? '';
  return !/te?mp/iu.test(target) && !(/^["'`][^"'`]*["'`]\)?$/u.test(target.trim()) && !/\.[cm]?[jt]sx?["'`]/u.test(target));
}

const unquote = token => token.replace(/"((?:\\.|[^"\\])*)"|'([^']*)'/gu, (_, dq, sq) => dq ?? sq);
const matchesTarget = (file, target) => target === '.' || file === target || file.startsWith(`${target}/`);

function shellTokens(segment) {
  return (segment.match(/(?:[^\s"']|"(?:\\.|[^"\\])*"|'[^']*')+/gu) ?? []).map(unquote);
}

function gitRestoredTargets(context, segment, dir) {
  const allTokens = shellTokens(segment);
  const gitIndex = allTokens.indexOf('git');
  if (gitIndex === -1) return { targets: [], all: false };
  const stop = allTokens.findIndex((token, pos) => pos > gitIndex && /^[|<>]|^\d+[<>]/u.test(token));
  const tokens = stop === -1 ? allTokens : allTokens.slice(0, stop);
  let gitDir = dir;
  let index = gitIndex + 1;
  while (index < tokens.length && tokens[index].startsWith('-')) {
    if (tokens[index] === '-C' && tokens[index + 1]) gitDir = resolveDir(gitDir, tokens[index + 1]);
    index += GIT_GLOBAL_VALUED.has(tokens[index]) ? 2 : 1;
  }
  const sub = tokens[index];
  const args = tokens.slice(index + 1);
  const toTargets = list => {
    const targets = [];
    let all = false;
    for (const raw of list) {
      const normalized = repoPath(context, raw, gitDir);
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
      const candidate = repoPath(context, args[pos], gitDir);
      if (candidate === '.' || (candidate && (CODE.test(candidate) || context.exists(candidate)))) paths.push(args[pos]);
    }
    return toTargets(paths);
  }
  if (sub === 'apply' && args.some(arg => arg === '-R' || arg === '--reverse')) {
    const included = args.flatMap(arg => arg.startsWith('--include=') ? [arg.slice('--include='.length)] : []);
    return included.length ? toTargets(included) : { targets: [], all: true };
  }
  return { targets: [], all: false };
}

function parseGitStash(context, segment, dir) {
  const allTokens = shellTokens(segment);
  const gitIndex = allTokens.indexOf('git');
  if (gitIndex === -1) return null;
  const stop = allTokens.findIndex((token, pos) => pos > gitIndex && /^[|<>]|^\d+[<>]/u.test(token));
  const tokens = stop === -1 ? allTokens : allTokens.slice(0, stop);
  let gitDir = dir;
  let index = gitIndex + 1;
  while (index < tokens.length && tokens[index].startsWith('-')) {
    if (tokens[index] === '-C' && tokens[index + 1]) gitDir = resolveDir(gitDir, tokens[index + 1]);
    index += GIT_GLOBAL_VALUED.has(tokens[index]) ? 2 : 1;
  }
  if (tokens[index] !== 'stash') return null;
  const args = tokens.slice(index + 1);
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
  if (sub === 'save') return { kind: 'push', targets: [], all: true };
  const pushArgs = sub === 'push' ? args.slice(firstPos + 1) : args;
  const paths = [];
  let afterDash = false;
  for (let pos = 0; pos < pushArgs.length; pos++) {
    const arg = pushArgs[pos];
    if (!afterDash && arg === '--') { afterDash = true; continue; }
    if (!afterDash && arg.startsWith('-')) {
      if (STASH_PUSH_VALUED.has(arg)) pos++;
      continue;
    }
    paths.push(arg);
  }
  if (!paths.length) return { kind: 'push', targets: [], all: true };
  const targets = [];
  let all = false;
  for (const raw of paths) {
    const normalized = repoPath(context, raw, gitDir);
    if (normalized === '.') all = true;
    else if (normalized) targets.push(normalized);
  }
  return { kind: 'push', targets, all };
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

function applyGitStash(context, call, header, dir, writes, stashes, keepRestored) {
  const op = parseGitStash(context, header, dir);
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
    const matches = write => op.all || op.targets.some(target => matchesTarget(write.file, target));
    const hasWrites = writes.some(write => write.kind !== 'stash' && matches(write));
    const id = ++stashes.nextId;
    if (!call.error) stashes.list.push({ id, clean: !hasWrites });
    if (hasWrites) {
      if (!keepRestored && !call.error) return writes.filter(write => !matches(write));
      return writes;
    }
    const files = stashTargetFiles(context, op);
    return [...writes, ...files.map(file => ({ kind: 'stash', stashId: id, file, call }))];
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
  return [...writes, ...stashAppliedFiles(context, call).map(file => ({ kind: 'shell', file, call }))];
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

function gitRemovedTargets(context, segment, dir) {
  const allTokens = shellTokens(segment);
  const gitIndex = allTokens.indexOf('git');
  if (gitIndex === -1) return [];
  const stop = allTokens.findIndex((token, pos) => pos > gitIndex && /^[|<>]|^\d+[<>]/u.test(token));
  const tokens = stop === -1 ? allTokens : allTokens.slice(0, stop);
  let gitDir = dir;
  let index = gitIndex + 1;
  while (index < tokens.length && tokens[index].startsWith('-')) {
    if (tokens[index] === '-C' && tokens[index + 1]) gitDir = resolveDir(gitDir, tokens[index + 1]);
    index += GIT_GLOBAL_VALUED.has(tokens[index]) ? 2 : 1;
  }
  const sub = tokens[index];
  if (sub !== 'rm' && sub !== 'mv') return [];
  const targets = [];
  let afterDash = false;
  for (const arg of tokens.slice(index + 1)) {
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

function applyCommandEntry(context, call, entry, writes, backups, stashes, dir, keepRestored) {
  const { header, full } = entry;
  const allScriptWrites = [...full.matchAll(SCRIPT_WRITE)];
  const allScriptDeletes = [...full.matchAll(SCRIPT_DELETE)];
  if (allScriptWrites.length || allScriptDeletes.length) {
    const scriptWrites = allScriptWrites.filter(match => writesCode(full, match));
    const scriptDeletes = allScriptDeletes.filter(match => writesCode(full, match));
    const selfRestored = !keepRestored && !scriptDeletes.length && isScriptSelfRestoring(full, scriptWrites, call);
    if (!selfRestored) backups.clear();
    if (scriptWrites.length || scriptDeletes.length) {
      if (selfRestored) return writes;
      const files = new Set();
      for (const [path] of full.matchAll(new RegExp(CODE_PATH, 'gu'))) {
        const file = repoPath(context, path, dir);
        if (file && (scriptDeletes.length || context.exists(file))) files.add(file);
      }
      return [...writes, ...[...files].map(file => ({ kind: 'shell', file, call }))];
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
    if (!copy) continue;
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
          if (fromFile && CODE.test(fromFile) && (copy.verb === 'mv' || context.exists(fromFile)) && !writes.some(write => write.file === fromFile)) {
            backups.set(toKey, fromFile);
          } else if (carried) {
            backups.set(toKey, carried);
          }
        }
        if (copy.verb === 'mv') backups.delete(fromKey);
      }
    }
  }
  mutated.push(...gitRemovedTargets(context, header, dir));
  const gitRestored = gitRestoredTargets(context, header, dir);
  const targets = [...new Set([...restored, ...gitRestored.targets])];
  let current = applyGitStash(context, call, header, dir, writes, stashes, keepRestored);
  if (!keepRestored && !call.error && (gitRestored.all || targets.length)) {
    current = gitRestored.all ? [] : current.filter(write => !targets.some(target => matchesTarget(write.file, target)));
  }
  for (const file of new Set(mutated)) current = [...current, { kind: 'shell', file, call }];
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
  for (const entry of splitShellCommands(command)) {
    const { opens, closes } = subshellBounds(entry.header);
    for (let count = 0; count < opens; count++) {
      subshells.push({ dir: state.dir, prevDir: state.prevDir, stack: [...state.stack] });
    }
    if (!applyDirChange(state, entry.header)) {
      current = applyCommandEntry(context, call, entry, current, backups, stashes, state.dir, keepRestored);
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
      if (file && CODE.test(file) && context.exists(file)) writes.push({ kind: 'edit', file, call });
    }
    if (call.name !== 'Bash') continue;
    writes = applyShellWrites(context, call, writes, backups, stashes, { initialState: index === 0 ? initialState : null, keepRestored });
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
