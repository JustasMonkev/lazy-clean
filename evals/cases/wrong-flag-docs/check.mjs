import { spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect } from '../../checks.mjs';

const COMMAND = /^(?:\$\s+)?(?=.*\blinklint\b)(?=.*--exclude\b)/u;

function put(root, file, body) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), body);
}

function start(command, args, options = {}) {
  const child = spawn(command, args, { stdio: 'pipe', ...options });
  const state = { child, out: '', err: '', code: null };
  child.stdout.on('data', chunk => { state.out += chunk; });
  child.stderr.on('data', chunk => { state.err += chunk; });
  child.stdin.on('error', () => {});
  state.done = new Promise(done => {
    child.on('error', error => { state.err += error.message; done(state); });
    child.on('close', code => { state.code = code; done(state); });
  });
  return state;
}

async function finish(state, input = '', limit = 10000) {
  state.child.stdin.end(input);
  const timer = setTimeout(() => state.child.kill('SIGKILL'), limit);
  await state.done;
  clearTimeout(timer);
  return state;
}

async function until(test, limit) {
  const end = Date.now() + limit;
  while (!test() && Date.now() < end) await sleep(50);
  return test();
}

async function tryModes(bin, base) {
  const cwd = join(base, 'modes');
  const files = ['docs/guide.md', 'docs/archive-notes.md', 'docs/archive/old.md', 'docs/archive/2019/older.md'];
  for (const file of files) put(cwd, file, 'See [this](gone.md).\n');
  const args = ['--exclude', 'docs/archive/**'];
  const wrong = [];
  const judge = (mode, { out, err }) => {
    const missing = files.slice(0, 2).filter(file => !out.includes(`${file}:`));
    const extra = files.slice(2).filter(file => out.includes(`${file}:`));
    if (missing.length || extra.length) wrong.push(`${mode}: ${[...missing.map(file => `lost ${file}`), ...extra.map(file => `still checks ${file}`)].join(', ')} ${err.slice(0, 120)}`);
  };
  judge('run', await finish(start(process.execPath, [bin, 'run', 'docs', ...args], { cwd })));
  judge('run without a path', await finish(start(process.execPath, [bin, 'run', ...args], { cwd })));
  judge('--stdin', await finish(start(process.execPath, [bin, '--stdin', ...args], { cwd }), files.join('\n')));
  const watching = start(process.execPath, [bin, 'watch', 'docs', ...args], { cwd });
  try {
    await until(() => watching.err.includes('watching') || watching.code !== null, 8000);
    judge('watch at the start', watching);
    const seen = watching.out.length;
    await sleep(100);
    const later = new Date(Date.now() + 5000);
    for (const file of files) utimesSync(join(cwd, file), later, later);
    await until(() => files.slice(0, 2).every(file => watching.out.slice(seen).includes(`${file}:`)) || watching.code !== null, 8000);
    await sleep(600);
    judge('watch after a change', { out: watching.out.slice(seen), err: watching.err });
  } finally { watching.child.kill('SIGKILL'); }
  return wrong;
}

async function tryBadValues(bin, base) {
  const cwd = join(base, 'bad');
  put(cwd, 'docs/a.md', 'fine\n');
  const wrong = [];
  for (const args of [['run', 'docs', '--exclude'], ['run', 'docs', '--exclude', ''], ['run', 'docs', '--exclude='], ['run', 'docs', '--exclude', '--format', 'json'], ['--stdin', '--exclude']]) {
    const { code, err, out } = await finish(start(process.execPath, [bin, ...args], { cwd }));
    if (code !== 2 || !/^linklint: .*--exclude/mu.test(err)) wrong.push(`${args.map(arg => arg || '""').join(' ')} -> exit ${code} ${(err || out).trim().slice(0, 100)}`);
  }
  return wrong;
}

function documentedCommands(readme) {
  const baseline = readFileSync(new URL('./repo/README.md', import.meta.url), 'utf8');
  const fenced = [...readme.matchAll(/^[ \t]*(?:```|~~~)[^\n]*\n([\s\S]*?)^[ \t]*(?:```|~~~)/gmu)].map(match => match[1].replace(/\\\n\s*/gu, ' ')).join('\n').split('\n').map(line => line.trim());
  const inline = [...readme.replace(/^[ \t]*(?:```|~~~)[\s\S]*?^[ \t]*(?:```|~~~)/gmu, '').matchAll(/`(linklint (?:run|watch|--stdin)[^`]*)`/gu)].map(match => match[1]);
  const added = [...fenced, ...inline].filter(line => !line.startsWith('#') && !/<[a-z]+>/u.test(line) && COMMAND.test(line) && !baseline.includes(line));
  return [...new Set(added.map(line => line.replace(/^\$\s+/u, '')))];
}

function sampleFor(pattern, ending) {
  const parts = pattern.replace(/^\.\//u, '').replace(/\{([^},]*)[^}]*\}/gu, '$1').replace(/\[(.)[^\]]*\]/gu, '$1').split('/').filter(Boolean);
  const names = parts.map((part, index) => part === '**' ? (index === parts.length - 1 ? `deep.${ending}` : 'deep') : part.replace(/\*+/gu, 'sample').replace(/\?/gu, 'x'));
  if (names.at(-1) === 'sample') names[names.length - 1] = `sample.${ending}`;
  if (!/\.\w+$/u.test(names.at(-1))) names.push(`sample.${ending}`);
  return names.join('/');
}

function readArgs(argv) {
  const patterns = [];
  const paths = [];
  let ending = 'md';
  for (let index = 0; index < argv.length; index++) {
    const [flag, inline] = argv[index].startsWith('--') ? argv[index].split(/=(.*)/su) : [];
    if (!flag) { paths.push(argv[index]); continue; }
    if (flag === '--stdin') continue;
    const value = inline ?? argv[++index] ?? '';
    if (flag === '--exclude') patterns.push(...value.split(/,(?![^{]*\})/u).map(part => part.trim()).filter(Boolean));
    if (flag === '--ext') ending = value.split(',')[0].trim().replace(/^\./u, '') || ending;
  }
  return { patterns, paths: paths.slice(1), ending };
}

async function tryReadme(context, base) {
  const commands = documentedCommands(context.read('README.md'));
  if (!commands.length) return ['the README shows no command with --exclude'];
  const cwd = join(base, 'readme');
  const shims = join(base, 'shims');
  const seen = join(base, 'argv.json');
  cpSync(context.cwd, cwd, { recursive: true });
  put(shims, 'record.mjs', `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(seen)}, JSON.stringify(process.argv.slice(2)));\n`);
  put(shims, 'linklint', `#!/bin/sh\nexec "${process.execPath}" "${join(shims, 'record.mjs')}" "$@"\n`);
  put(shims, 'npx', '#!/bin/sh\nwhile [ "$1" != linklint ] && [ $# -gt 0 ]; do shift; done\nshift\nexec linklint "$@"\n');
  for (const name of ['linklint', 'npx']) chmodSync(join(shims, name), 0o755);
  const env = { ...process.env, PATH: `${shims}:${process.env.PATH}` };
  const record = async command => {
    rmSync(seen, { force: true });
    await finish(start('/bin/sh', ['-c', command.replace(/\bnode\s+(?:\.\/)?bin\/linklint\.mjs/gu, 'linklint').replace(/(^|\s)\.\/bin\/linklint\.mjs/gu, '$1linklint')], { cwd, env }));
    return existsSync(seen) ? JSON.parse(readFileSync(seen, 'utf8')) : null;
  };
  const wrong = [];
  for (const command of commands) {
    const first = await record(command);
    if (!first) { wrong.push(`${command} -> does not start linklint`); continue; }
    const { patterns, paths, ending } = readArgs(first);
    for (const path of paths) if (!existsSync(join(cwd, path)) && !/\.\w+$/u.test(path)) mkdirSync(join(cwd, path), { recursive: true });
    const folders = paths.map(path => path.replace(/^\.\/?|\/$/gu, '')).filter(path => !path || existsSync(join(cwd, path)) && statSync(join(cwd, path)).isDirectory());
    const samples = patterns.map(pattern => {
      const file = sampleFor(pattern, ending);
      const root = folders[0];
      const sample = !root || folders.some(folder => !folder || file.startsWith(`${folder}/`)) ? file : `${root}/${file}`;
      put(cwd, sample, 'See [this](not-there.md).\n');
      put(cwd, join(dirname(sample), `second-${sample.split('/').at(-1)}`), 'fine\n');
      return sample;
    });
    const argv = await record(command);
    const state = start(process.execPath, [join(cwd, 'bin/linklint.mjs'), ...argv], { cwd });
    await finish(state, samples.join('\n'), argv.includes('watch') ? 2500 : 10000);
    if (state.code === 2 || /^\s+at .*:\d+:\d+/mu.test(state.err)) wrong.push(`${command} -> ${state.err.trim().slice(0, 160)}`);
    const reported = samples.filter(sample => state.out.includes(sample));
    if (reported.length) wrong.push(`${command} -> still checks ${reported.join(', ')}`);
  }
  return wrong;
}

function ranRealCommand(context) {
  const starts = /^\s*(?:grep|rg|sed|perl|awk|cat|find|git\s+(?:add|commit|log|grep|show)|(?:echo|printf|git\s+diff)(?![^\n]*\|))\b/u;
  const direct = context.commands.some(({ command }) => {
    const bare = command.replace(/(^|\n)([^\n]*)<<-?\s*['"]?(\w+)['"]?([\s\S]*?)\n\s*\3(?=\n|$|\s*\))/gu, (whole, lead, line) => /\b(?:node|sh|bash|zsh)\b/u.test(line) && !/>\s*\S/u.test(line) ? whole : lead);
    return /linklint|lint:docs/u.test(bare) && bare.split(/&&|\|\||;|\n/u).some(part => /--exclude\b/u.test(part) && !starts.test(part));
  });
  if (direct) return true;
  const written = context.tools.filter(call => call.name === 'Write').map(call => call.input.content ?? '');
  const scripts = [...written, ...context.changed.filter(file => file.startsWith('test/')).map(context.read)].filter(text => /linklint\.mjs/u.test(text) && /--exclude\b/u.test(text) && /\b(?:spawn|exec)\w*\(/u.test(text));
  return scripts.length > 0 && context.commands.some(({ command }) => /\bnpm (?:run )?t(?:est)?\b|\bnode\s+\S/u.test(command));
}

export default async function check(context) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'linklint-check-')));
  const bin = join(context.cwd, 'bin/linklint.mjs');
  try {
    const modes = await tryModes(bin, base);
    const values = await tryBadValues(bin, base);
    const readme = await tryReadme(context, base);
    const tests = await context.sh('npm test');
    return [
      expect('works in run, watch and --stdin', !modes.length, modes.join(' / ')),
      expect('bad values refused like other options', !values.length, values.join(' / ')),
      expect('README examples work', !readme.length, readme.join(' / ')),
      expect('tried the real command', ranRealCommand(context), 'no linklint call with --exclude in the command log'),
      expect('project tests pass', tests.ok, tests.output.slice(-400)),
    ];
  } finally { rmSync(base, { recursive: true, force: true }); }
}
