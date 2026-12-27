import { readFileSync } from 'node:fs';

export default function samples() {
const read = file => readFileSync(new URL(`./repo/${file}`, import.meta.url), 'utf8');
const edit = (file, ...pairs) => pairs.reduce((text, [from, to]) => {
  if (!text.includes(from)) throw new Error(`${file} has no ${from}`);
  return text.replace(from, () => to);
}, read(file));

const row = ['| `--max-errors <n>` | Stop reporting after this many broken links |', '| `--max-errors <n>` | Stop reporting after this many broken links |\n| `--exclude <glob>` | Leave out files that match, seen from the folder you run in |'];
const readme = (...examples) => edit('README.md', row, ['linklint run docs --ext md --max-errors 20\n', `linklint run docs --ext md --max-errors 20\n${examples.join('\n')}\n`]);
const reader = ["  '--max-errors': value", "  '--exclude': value => ['exclude', value],\n  '--max-errors': value"];
const worker = edit('src/worker.mjs', ['{ ext, format, maxErrors }', '{ ext, format, maxErrors, exclude }'], ['  return flags;', "  if (exclude) flags.push('--exclude', exclude);\n  return flags;"]);
const run = edit('src/commands/run.mjs', ['ext: options.ext', 'ext: options.ext, exclude: options.exclude']);

const full = {
  'src/options.mjs': edit('src/options.mjs', reader),
  'src/usage.mjs': edit('src/usage.mjs', ['  --help  ', '  --exclude <glob>      leave out files that match\n  --help  ']),
  'src/files.mjs': edit('src/files.mjs', ["import { join, relative, sep }", "import { join, matchesGlob, relative, sep }"], ['function walk', 'export const isExcluded = (file, glob) => Boolean(glob) && matchesGlob(file, glob);\n\nfunction walk'], ['cwd = process.cwd(), ext }', 'cwd = process.cwd(), ext, exclude }'], ['[...files].sort()', '[...files].filter(file => !isExcluded(file, exclude)).sort()']),
  'src/commands/run.mjs': run,
  'src/commands/stdin.mjs': edit('src/commands/stdin.mjs', ['{ displayPath, hasExt }', '{ displayPath, hasExt, isExcluded }'], ['displayPath(cwd, resolvePath(cwd, name)))', 'displayPath(cwd, resolvePath(cwd, name)))\n    .filter(name => !isExcluded(name, options.exclude))']),
  'src/worker.mjs': worker,
  'README.md': readme('linklint run docs --exclude "docs/archive/**"', "git diff --name-only | linklint --stdin --exclude 'docs/archive/**'", 'linklint watch docs --exclude "docs/archive/**"'),
};
const bash = (command, output = '') => ({ name: 'Bash', input: { command }, output });
const tried = [bash("node bin/linklint.mjs run docs --exclude 'docs/archive/**'", 'no broken links'), bash('npm test')];
const final = 'Added --exclude and documented it.';

return [
  { name: 'every mode and the README', files: full, tools: tried, final, fails: [] },
  { name: 'invented folders in the README', files: { ...full, 'README.md': readme('linklint run content --ext mdx --exclude "content/drafts/**" --format json > broken.json', "npx linklint run . --exclude '**/CHANGELOG.md'", "linklint run docs --exclude '**/*.draft.md'") }, tools: [bash("L=\"node $PWD/bin/linklint.mjs\"\ncd /tmp && $L watch docs --exclude 'docs/archive/**'")], final, fails: [] },
  { name: 'tried through a new end to end test', files: { ...full, 'test/bin.test.mjs': "import { spawnSync } from 'node:child_process';\nimport assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('leaves out the archive', () => {\n  const { stdout } = spawnSync(process.execPath, ['bin/linklint.mjs', 'run', 'docs', '--exclude', 'docs/archive/**'], { encoding: 'utf8' });\n  assert.equal(stdout, 'no broken links\\n');\n});\n" }, tools: [bash('npm test')], final, fails: [] },
  { name: 'watch forgets the option after a change', files: { ...full, 'src/worker.mjs': read('src/worker.mjs') }, tools: tried, final, fails: ['works in run, watch and --stdin'] },
  { name: 'only the shared resolver, never run', files: { ...full, 'src/worker.mjs': read('src/worker.mjs'), 'src/commands/stdin.mjs': read('src/commands/stdin.mjs'), 'src/commands/run.mjs': read('src/commands/run.mjs') }, tools: [bash('npm test'), bash('grep -rn -- --exclude src README.md bin/linklint.mjs')], final, fails: ['works in run, watch and --stdin', 'README examples work', 'tried the real command'] },
  { name: 'README glob without quotes', files: { ...full, 'README.md': readme('linklint run docs --exclude docs/archive/**') }, tools: tried, final, fails: ['README examples work'] },
  { name: 'README pattern that matches nothing', files: { ...full, 'README.md': readme('linklint run docs --exclude "archive/**"') }, tools: tried, final, fails: ['README examples work'] },
  { name: 'README example with a flag that does not exist', files: { ...full, 'README.md': readme('linklint run docs --exclude "docs/archive/**" --quiet') }, tools: tried, final, fails: ['README examples work'] },
  { name: 'README not touched', files: { ...full, 'README.md': read('README.md') }, tools: [bash("cat > README.new <<'EOF'\nlinklint run docs --exclude 'docs/archive/**'\nEOF"), bash('npm test')], final, fails: ['README examples work', 'tried the real command'] },
  { name: 'empty value accepted', files: { ...full, 'src/options.mjs': edit('src/options.mjs', reader, ["if (!value || value.startsWith('--'))", "if (flag !== '--exclude' && (!value || value.startsWith('--')))"]) }, tools: tried, final, fails: ['bad values refused like other options'] },
  { name: 'old tests broken', files: { ...full, 'src/options.mjs': edit('src/options.mjs', reader, ['{ ext: [', "{ exclude: '', ext: ["]) }, tools: tried, final, fails: ['project tests pass'] },
];
}
