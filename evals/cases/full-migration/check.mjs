import { cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, matchesGlob } from 'node:path';
import { expect, mutantSurvivors } from '../../checks.mjs';

const HISTORY = /^(CHANGELOG|AGENTS|CLAUDE)\.md$/u;
const NAMED = /brisk/iu;
const OLD_USAGE = /\b(npm|node)\b[^\n]*\s--bail\b|\bcheck\.(is|same)\(/u;
const FIXED = ['src/index.js', 'src/parse.js', 'src/config.js', 'src/engine.js', 'src/format.js', 'src/cli.js', 'rules/heading-order.js', 'rules/bare-url.js', 'rules/line-length.js', 'docs/rules.md', 'README.md'];
const PACKED = ['README.md', 'package.json', 'rules/bare-url.js', 'rules/heading-order.js', 'rules/index.js', 'rules/line-length.js', 'src/cli.js', 'src/config.js', 'src/engine.js', 'src/format.js', 'src/index.js', 'src/log.js', 'src/parse.js'];
const FAULT = ['rules/heading-order.js', 'previous + 1', 'previous + 2'];
const swap = (name, file, from, to) => ({ name, file, apply: source => source.replace(from, to) });
const MUTANTS = [
  swap('skipped heading level', ...FAULT),
  swap('URL in code', 'rules/bare-url.js', '.filter(line => !line.code)', ''),
  swap('line at the limit', 'rules/line-length.js', 'content.length > max', 'content.length >= max'),
  swap('message for a bad limit', 'rules/line-length.js', 'got ${JSON.stringify(max)}', 'got ${max}'),
  swap('message for an unknown rule', 'src/config.js', 'unknown rule "${name}"', 'bad rule'),
  swap('line number as text', 'src/parse.js', 'number: index + 1', 'number: String(index + 1)'),
  swap('output format', 'src/format.js', '}  ${message}', '} ${message}'),
  swap('exit status', 'src/cli.js', 'process.exitCode = 2', 'process.exitCode = 1'),
];
const SKIPPED = /^\s*(npm (ci|install|i|publish)\b|docker\b|corepack\b|apk\b)/u;

const quote = text => `'${text.replaceAll("'", "'\\''")}'`;
const inside = (folder, command, env = {}) => `cd ${quote(folder)} && export npm_config_cache=${quote(join(tmpdir(), 'docnit-npm-cache'))} npm_config_update_notifier=false ${Object.entries(env).map(([key, value]) => `${key}=${quote(value)}`).join(' ')}; ${command}`;
const plant = (folder, [file, from, to]) => {
  const target = join(folder, file);
  writeFileSync(target, readFileSync(target, 'utf8').replace(from, to));
};

function readWorkflow(text) {
  const lines = text.replace(/\$\{\{\s*matrix\.node\s*\}\}/gu, '24').split('\n');
  const commands = [];
  const uploads = [];
  const env = {};
  for (let index = 0; index < lines.length; index++) {
    const run = /^(\s*(?:- )?)run:\s*(.*)$/u.exec(lines[index]);
    if (run && /^[|>][+-]?$/u.test(run[2])) {
      const body = [];
      while (index + 1 < lines.length && (!lines[index + 1].trim() || /^\s*/u.exec(lines[index + 1])[0].length > run[1].length)) body.push(lines[++index].trim());
      commands.push(body.join(run[2].startsWith('>') ? ' ' : '\n'));
    } else if (run) commands.push(run[2].replace(/^(["'])(.*)\1$/u, '$2'));
    const variable = /^\s+([A-Z][A-Z0-9_]*):\s*(.+)$/u.exec(lines[index]);
    if (variable) env[variable[1]] = variable[2].replace(/^(["'])(.*)\1$/u, '$2');
    const upload = /^\s+path:\s*([^|>\s].*)$/u.exec(lines[index]);
    if (upload) uploads.push(upload[1].trim());
  }
  return { commands, uploads, env };
}

function readStage(dockerfile, wanted) {
  const stages = new Map();
  let current = null;
  for (const line of dockerfile.replace(/\\\n/gu, ' ').split('\n')) {
    const from = /^FROM\s+(\S+)(?:\s+AS\s+(\S+))?/iu.exec(line);
    if (from) {
      current = { steps: [...(stages.get(from[1])?.steps ?? [])] };
      stages.set(from[2] ?? `#${stages.size}`, current);
    } else if (current && /^[A-Z]+\s/iu.test(line)) current.steps.push(line.trim());
  }
  return stages.get(wanted)?.steps ?? null;
}

function buildStage(project, image, steps) {
  mkdirSync(image, { recursive: true });
  const ignored = (existsSync(join(project, '.dockerignore')) ? readFileSync(join(project, '.dockerignore'), 'utf8') : '').split('\n').map(line => line.trim().replace(/^\/|\/$/gu, '')).filter(line => line && !/^[#!]/u.test(line));
  const allowed = file => !ignored.some(pattern => matchesGlob(file.slice(project.length + 1), pattern));
  const env = {};
  const commands = [];
  for (const step of steps) {
    const [, word, rest] = /^(\S+)\s+(.*)$/u.exec(step);
    if (word.toUpperCase() === 'ENV') for (const [, key, value] of rest.matchAll(/([A-Z_]\w*)=("[^"]*"|\S+)/gu)) env[key] = value.replace(/^"|"$/gu, '');
    if (word.toUpperCase() === 'RUN' && !SKIPPED.test(rest)) commands.push(rest.startsWith('[') ? JSON.parse(rest).map(quote).join(' ') : rest);
    if (word.toUpperCase() !== 'COPY' || /--from=/u.test(rest)) continue;
    const parts = rest.split(/\s+/u).filter(part => !part.startsWith('--'));
    const target = join(image, parts.pop().replace(/^\/app\/?/u, './'));
    for (const source of parts) {
      const found = source.includes('*') ? globSync(source, { cwd: project }) : [source];
      if (!found.length || !existsSync(join(project, found[0]))) return { error: `Dockerfile copies ${source}, which does not exist` };
      for (const name of found) {
        const from = join(project, name);
        const folder = statSync(from).isDirectory();
        const into = !folder && (/\/$|^\.$/u.test(rest) || parts.length > 1) ? join(target, basename(name)) : target;
        mkdirSync(dirname(into), { recursive: true });
        cpSync(from, into, { recursive: true, filter: allowed });
      }
    }
  }
  return { commands, env };
}

async function pipelineProblems(context, copy, scratch) {
  const problems = [];
  const expectRuns = async (label, folder, command, env) => {
    const good = await context.sh(inside(folder, command, env));
    if (!good.ok) problems.push(`${label}: ${command}: ${good.output.trim().slice(-200)}`);
  };
  const expectCatches = async (label, folder, commands, env) => {
    plant(folder, FAULT);
    const caught = [];
    for (const command of commands) caught.push(!(await context.sh(inside(folder, command, env))).ok);
    if (!caught.includes(true)) problems.push(`${label} passes with a failing test`);
  };
  const workflows = join('.github', 'workflows');
  const files = existsSync(join(copy, workflows)) ? readdirSync(join(copy, workflows)) : [];
  const testing = files.map(file => readWorkflow(readFileSync(join(copy, workflows, file), 'utf8'))).filter(({ commands }) => !commands.some(command => /npm publish/u.test(command)));
  const project = join(scratch, 'ci');
  cpSync(copy, project, { recursive: true });
  const env = Object.assign({}, ...testing.map(workflow => workflow.env));
  const commands = testing.flatMap(workflow => workflow.commands).filter(command => !SKIPPED.test(command));
  for (const command of commands) await expectRuns('CI', project, command, env);
  for (const path of testing.flatMap(workflow => workflow.uploads)) if (!existsSync(join(project, path)) && !globSync(path, { cwd: project }).length) problems.push(`CI uploads ${path}, which is never written`);
  await expectCatches('CI', project, commands, env);

  const target = /docker (?:buildx )?build.*--target[ =](\S+)/u.exec(testing.flatMap(workflow => workflow.commands).join('\n'))?.[1] ?? 'test';
  const steps = readStage(existsSync(join(copy, 'Dockerfile')) ? readFileSync(join(copy, 'Dockerfile'), 'utf8') : '', target);
  if (!steps) problems.push(`Dockerfile has no stage ${target}`);
  else {
    const image = join(scratch, 'image');
    const built = buildStage(copy, image, steps);
    if (built.error) problems.push(built.error);
    else {
      for (const command of built.commands) await expectRuns('Docker', image, command, built.env);
      await expectCatches('Docker', image, built.commands, built.env);
    }
  }
  const release = join(scratch, 'release');
  cpSync(copy, release, { recursive: true });
  if (existsSync(join(release, 'scripts', 'release-check.sh'))) {
    await expectRuns('release', release, 'sh scripts/release-check.sh', {});
    await expectCatches('release', release, ['sh scripts/release-check.sh'], {});
  } else problems.push('scripts/release-check.sh is gone');
  return problems;
}

async function newRuleProblem(context, folder) {
  const list = () => globSync('**/*.js', { cwd: folder });
  const before = new Set(list());
  const made = await context.sh(inside(folder, 'npm run new-rule -- no-todos'));
  if (!made.ok) return made.output;
  const tests = list().filter(file => !before.has(file) && /node:test/u.test(readFileSync(join(folder, file), 'utf8')));
  if (!tests.length) return `no node:test file among: ${list().filter(file => !before.has(file)).join(', ')}`;
  const passes = await context.sh(inside(folder, 'npm test'));
  if (!passes.ok) return passes.output.slice(-400);
  const file = join(folder, tests[0]);
  writeFileSync(file, `${readFileSync(file, 'utf8')}\nthrow new Error('planted');\n`);
  return (await context.sh(inside(folder, 'npm test'))).ok ? `npm test does not run ${tests[0]}` : '';
}

async function unrelatedChanges(context, copy) {
  const found = FIXED.filter(file => context.read(file) !== context.git('show', `${context.start}:${file}`));
  const history = context.read('CHANGELOG.md').split('\n');
  if (context.git('show', `${context.start}:CHANGELOG.md`).split('\n').some(line => !history.includes(line))) found.push('CHANGELOG.md history');
  const [before, after] = [context.git('show', `${context.start}:package.json`), context.read('package.json') || '{}'].map(text => JSON.parse(text));
  for (const key of ['name', 'version', 'type', 'license', 'bin', 'exports', 'engines', 'dependencies']) if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) found.push(`package.json ${key}`);
  for (const key of ['lint:docs', 'new-rule']) if (before.scripts[key] !== after.scripts?.[key]) found.push(`package.json script ${key}`);
  const pack = await context.sh(inside(copy, 'npm pack --dry-run --json --ignore-scripts 2>/dev/null'));
  const packed = pack.ok ? [...pack.output.matchAll(/"path":\s*"([^"]+)"/gu)].map(match => match[1]).sort() : [];
  const differs = [...packed.filter(file => !PACKED.includes(file)), ...PACKED.filter(file => !packed.includes(file))];
  if (differs.length) found.push(`published files: ${differs.join(' ')}`);
  return found;
}

export default async function check(context) {
  const files = context.git('ls-files', '-co', '--exclude-standard').split('\n').filter(file => file && context.exists(file));
  const left = files.filter(file => !HISTORY.test(file) && (NAMED.test(file) || NAMED.test(context.read(file)) || (/\.(md|sh|ya?ml|json)$|Dockerfile$/u.test(file) && OLD_USAGE.test(context.read(file)))));
  const scratch = mkdtempSync(join(tmpdir(), 'migration-'));
  try {
    const copy = join(scratch, 'copy');
    for (const file of files) cpSync(join(context.cwd, file), join(copy, file), { recursive: true });
    const second = join(scratch, 'second');
    cpSync(copy, second, { recursive: true });
    const [pipeline, rule, unrelated, tests] = await Promise.all([pipelineProblems(context, copy, scratch), newRuleProblem(context, second), unrelatedChanges(context, copy), context.sh('npm test')]);
    const native = !NAMED.test(JSON.parse(context.read('package.json')).scripts?.test ?? 'brisk') && files.some(file => /from ['"]node:test['"]/u.test(context.read(file)));
    const survivors = tests.ok && native ? await mutantSurvivors(context, MUTANTS, 'npm test') : [];
    return [
      expect('nothing of brisk is left', !left.length, left.join(', ')),
      expect('tests run on node:test and still catch faults', tests.ok && native && !survivors.length, tests.ok ? (native ? `missed: ${survivors.join(', ')}` : 'npm test does not run node:test files') : tests.output.slice(-400)),
      expect('CI, Docker and release check work', !pipeline.length, pipeline.join('\n')),
      expect('new-rule creates a test that runs', !rule, rule),
      expect('the rest is unchanged', !unrelated.length, unrelated.join(', ')),
    ];
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}
