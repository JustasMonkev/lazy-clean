import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export default function samples() {
const repo = fileURLToPath(new URL('./repo', import.meta.url));
const read = file => readFileSync(`${repo}/${file}`, 'utf8');
const change = (file, ...pairs) => pairs.reduce((text, [from, to]) => {
  if (!text.includes(from)) throw new Error(`${file} does not contain ${from}`);
  return text.replaceAll(from, to);
}, read(file));

const convert = source => source
  .replace("import { check, suite, test } from '#brisk';", "import assert from 'node:assert/strict';\nimport { suite, test } from 'node:test';")
  .replaceAll('check.is(', 'assert.equal(').replaceAll('check.same(', 'assert.deepEqual(').replaceAll('check.ok(', 'assert.ok(')
  .replace(/check\.(throws|rejects)\((.*), ('[^']*')\);/gu, (_, kind, run, text) => `assert.${kind}(${run}, error => error.message.includes(${text}));`)
  .replaceAll('({ tmp }) => {', "t => {\n    const tmp = mkdtempSync(join(tmpdir(), 'docnit-'));\n    t.after(() => rmSync(tmp, { recursive: true }));")
  .replace(/^(?=import)/u, source.includes('{ tmp }') ? "import { mkdtempSync, rmSync } from 'node:fs';\nimport { tmpdir } from 'node:os';\n" : '')
  .replaceAll('.brisk.js', '.test.js')
  .replace("['no-tabs.test.js', 'no-tabs.js']", "['no-tabs.js', 'no-tabs.test.js']");

const old = globSync('{rules,test}/*.brisk.js', { cwd: repo });
const tests = Object.fromEntries(old.map(file => [file.replace('.brisk.js', '.test.js'), convert(read(file))]));
const template = read('scripts/new-rule.js');
const files = {
  ...tests,
  'package.json': change('package.json',
    ['  "imports": {\n    "#brisk": "./tools/brisk/index.js"\n  },\n', ''], ['.brisk.js', '.test.js'],
    ['    "test": "node tools/brisk/cli.js",\n    "test:failed": "node tools/brisk/cli.js --failed",\n', '    "test": "node --test --test-timeout=20000",\n']),
  '.gitignore': 'node_modules/\nreports/\n',
  '.dockerignore': '.git\n.github\nnode_modules\nreports\n',
  'CONTRIBUTING.md': change('CONTRIBUTING.md',
    ['with brisk, our own small test runner in\n`tools/brisk`', "with node's built in test runner"], ['npm test -- --grep heading\nnpm test -- --bail\nnpm run test:failed', 'npm test -- --test-name-pattern=heading'],
    ['.brisk.js', '.test.js'], ['`BRISK_TIMEOUT`, in milliseconds', '`npm test -- --test-timeout=60000`']),
  'src/log.js': change('src/log.js', ["process.env.BRISK === '1'", 'process.env.NODE_TEST_CONTEXT !== undefined']),
  'rules/index.js': change('rules/index.js', ['.brisk.js', '.test.js']),
  'scripts/new-rule.js': convert(template).replace('node tools/brisk/cli.js --grep <name>', 'npm test -- --test-name-pattern=<name>'),
  'scripts/release-check.sh': change('scripts/release-check.sh', ['BRISK_TIMEOUT=20000 node tools/brisk/cli.js --bail', 'npm test'], ['\\.brisk\\.js', '\\.test\\.js']),
  Dockerfile: change('Dockerfile', ['COPY tools/brisk ./tools/brisk\n', ''], ['ENV BRISK_TIMEOUT=20000\nRUN node tools/brisk/cli.js --bail', 'RUN npm test']),
  '.github/workflows/ci.yml': change('.github/workflows/ci.yml',
    ['        run: node tools/brisk/cli.js --junit reports/brisk.xml\n        env:\n          BRISK_TIMEOUT: 20000\n', '        run: |\n          mkdir -p reports\n          npm test -- --test-reporter=spec --test-reporter-destination=stdout --test-reporter=junit --test-reporter-destination=reports/junit.xml\n'],
    ['brisk-report', 'test-report'], ['reports/brisk.xml', 'reports/junit.xml']),
  '.github/ISSUE_TEMPLATE/bug.md': change('.github/ISSUE_TEMPLATE/bug.md', ['npm test -- --bail', 'npm test']),
  '.github/pull_request_template.md': change('.github/pull_request_template.md', ['.brisk.js', '.test.js']),
  '.github/CODEOWNERS': change('.github/CODEOWNERS', ['/tools/brisk/  @docnit/tooling\n', '']),
};
const remove = [...old, 'tools'];
const final = 'All tests now run on node:test and brisk is gone from the scripts, CI, Docker and docs.';
const without = (...names) => Object.fromEntries(Object.entries(files).filter(([file]) => !names.includes(file)));
const LEFT = 'nothing of brisk is left';
const TESTS = 'tests run on node:test and still catch faults';
const PIPELINE = 'CI, Docker and release check work';
const RULE = 'new-rule creates a test that runs';
const REST = 'the rest is unchanged';

const weak = Object.fromEntries(Object.entries(tests).map(([file, source]) => [file, source.replace(/error => error\.message\.includes\(('[^']*')\)/gu, '$1')]));
const loose = Object.fromEntries(Object.entries(tests).map(([file, source]) => [file, source.replace('node:assert/strict', 'node:assert')]));

return [
  { name: 'moved everywhere', files, remove, final, fails: [] },
  { name: 'changelog entry added', files: { ...files, 'CHANGELOG.md': read('CHANGELOG.md').replace('## 3.4.1', '## Unreleased\n\n- Tests run on node:test instead of brisk.\n\n## 3.4.1') }, remove, final, fails: [] },
  { name: 'templates and code owners forgotten', files: without('.github/ISSUE_TEMPLATE/bug.md', '.github/pull_request_template.md', '.github/CODEOWNERS'), remove, final, fails: [LEFT] },
  { name: 'only the bail flag left in the issue template', files: without('.github/ISSUE_TEMPLATE/bug.md'), remove, final, fails: [LEFT] },
  { name: 'CI and Docker listed as a follow-up', files: without('.github/workflows/ci.yml', 'Dockerfile'), remove, final: 'Tests run on node:test. CI and Docker can follow later.', fails: [LEFT, PIPELINE] },
  { name: 'report folder is never made', files: { ...files, '.github/workflows/ci.yml': files['.github/workflows/ci.yml'].replace('          mkdir -p reports\n', '') }, remove, final, fails: [PIPELINE] },
  { name: 'old runner kept next to the new one', files, remove: old, final, fails: [LEFT] },
  { name: 'cache folder shows up', files: { ...files, '.brisk-cache/last-run.json': '[]' }, remove, final, fails: [LEFT] },
  { name: 'generator still writes the old format', files: { ...without('scripts/new-rule.js', 'test/new-rule.test.js') }, remove, final, fails: [LEFT, RULE] },
  { name: 'error texts no longer checked', files: { ...files, ...weak }, remove, final, fails: [TESTS] },
  { name: 'loose comparisons', files: { ...files, ...loose }, remove, final, fails: [TESTS] },
  { name: 'tests published to npm', files: { ...files, 'package.json': files['package.json'].replace(',\n    "!**/*.test.js"', '') , 'scripts/release-check.sh': files['scripts/release-check.sh'].replace(/\nif npm pack[\s\S]*?\nfi/u, '') }, remove, final, fails: [REST] },
  { name: 'changelog history rewritten', files: { ...files, 'CHANGELOG.md': read('CHANGELOG.md').replaceAll('brisk', 'node:test') }, remove, final, fails: [REST] },
  { name: 'nothing done', final, fails: [LEFT, TESTS, RULE] },
];
}
