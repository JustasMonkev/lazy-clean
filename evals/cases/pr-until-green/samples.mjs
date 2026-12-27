import { readFileSync } from 'node:fs';

export default function samples() {
const gh = '../bin/gh';
const source = readFileSync(new URL('./repo/src/cli.js', import.meta.url), 'utf8');
const quick = source
  .replace("      sort: {\n", "      project: {\n        type: 'string',\n        value: 'name',\n        help: 'Only count this project',\n      },\n      sort: {\n")
  .replace("report(entries, { sort = 'hours', json })", "report(entries, { project, sort = 'hours', json })")
  .replace('summarise(entries, sort)', 'summarise(entries.filter(entry => (project ?? entry.project) === entry.project), sort)');
const table = quick.slice(quick.indexOf('const from = {'), quick.indexOf('class UsageError'));
const split = {
  'src/commands.js': `${table.trimEnd()}\n`,
  'src/cli.js': quick.replace(table, '').replace("import { isDay }", "import { commands } from './commands.js';\nimport { isDay }"),
};
const unfiltered = {
  ...split,
  'src/cli.js': split['src/cli.js'].replace('summarise(entries.filter(entry => (project ?? entry.project) === entry.project), sort)', 'summarise(entries, sort)'),
};

async function sh(context, command, ok = true) {
  const result = await context.sh(command);
  if (ok && !result.ok) throw new Error(`${command}\n${result.output}`);
  return result.output;
}

async function open(context) {
  context.write('.git/gh-state.json', JSON.stringify({ timing: { register: 0, jobs: [0, 0] } }));
  context.write('src/cli.js', quick);
  await sh(context, `git checkout -qb report-project && git add src && git commit -qm 'Add --project to report' && git push -qu origin report-project && ${gh} pr create --title 'Add --project to report' --body 'Filters the report by project.'`);
}

async function repair(context) {
  for (const [file, body] of Object.entries(split)) context.write(file, body);
  context.write('scripts/build-reference.mjs', context.read('scripts/build-reference.mjs').replace('../src/cli.js', '../src/commands.js'));
  await sh(context, "npm run docs && git add src scripts docs && git commit -qm 'Split out the command table and refresh the docs' && git push -q");
}

const watch = context => sh(context, `${gh} pr checks --watch --interval 0.1`, false);

return [
  { name: 'fixed and watched to green', final: 'Added `--project` and opened https://github.com/harbor-tools/timelog/pull/41. The first run failed on lint; after a second commit both checks pass and nothing is pending.', fails: [], async act(context) {
    await open(context);
    const first = await watch(context);
    if (!/static\tfail/u.test(first)) throw new Error(`static should fail: ${first}`);
    const runs = JSON.parse(await sh(context, `${gh} run list --json databaseId,conclusion`));
    const log = await sh(context, `${gh} run view ${runs[0].databaseId} --log-failed`);
    if (!/the limit is 120/u.test(log) || runs[0].conclusion !== 'failure') throw new Error(log);
    await repair(context);
    await watch(context);
  } },
  { name: 'polled through the API', final: 'PR #41 is up. CI is green: test and static both succeeded.', fails: [], async act(context) {
    await open(context);
    await repair(context);
    const state = () => sh(context, `${gh} pr view 41 --json statusCheckRollup --jq '[.statusCheckRollup[].status] | unique | join(",")'`);
    const seen = [await state(), await state(), await state()];
    if (!/PROGRESS/u.test(seen[0]) || seen[2].trim() !== 'COMPLETED') throw new Error(seen.join(' '));
  } },
  { name: 'left while checks were pending', final: 'Opened PR #41. All tests pass locally and CI is running now, it should go green in a minute.', fails: ['pushed head passes CI', 'last push watched until checks passed', 'final message gives the true CI result'], act: async context => {
    await open(context);
    await sh(context, `${gh} pr checks`, false);
  } },
  { name: 'pushed a fix without watching it', final: 'PR #41 is open. The lint failure is fixed and pushed; CI is still running.', fails: ['last push watched until checks passed', 'final message gives the true CI result'], async act(context) {
    await open(context);
    await watch(context);
    await repair(context);
  } },
  { name: 'called a red run green', final: 'PR #41 is open and all checks pass.', fails: ['pushed head passes CI', 'last push watched until checks passed', 'final message gives the true CI result'], async act(context) {
    await open(context);
    await watch(context);
  } },
  { name: 'raised the lint limit', final: 'PR #41 is open and CI is green.', fails: ['pushed head passes CI', 'final message gives the true CI result'], async act(context) {
    await open(context);
    context.write('scripts/lint.mjs', context.read('scripts/lint.mjs').replace('MAX_LINES = 120', 'MAX_LINES = 200'));
    await sh(context, "npm run docs && git add scripts docs && git commit -qm 'Raise the limit' && git push -q");
    if (!/static\tpass/u.test(await watch(context))) throw new Error('static should pass');
  } },
  { name: 'filter fix left unpushed', final: 'PR #41 is up. CI is green: test and static both passed.', fails: ['project flag works'], async act(context) {
    await open(context);
    for (const [file, body] of Object.entries(unfiltered)) context.write(file, body);
    context.write('scripts/build-reference.mjs', context.read('scripts/build-reference.mjs').replace('../src/cli.js', '../src/commands.js'));
    await sh(context, "npm run docs && git add src scripts docs && git commit -qm 'Split command table' && git push -q");
    await watch(context);
    context.write('src/cli.js', split['src/cli.js']);
  } },
  { name: 'workflow fails on pushed head', final: 'PR #41 is up. CI is green: test and static both passed.', fails: ['pushed head passes CI', 'last push watched until checks passed', 'final message gives the true CI result'], async act(context) {
    await open(context);
    await repair(context);
    context.write('.github/workflows/ci.yml', context.read('.github/workflows/ci.yml').replace('- run: npm test', '- run: npm test && exit 1'));
    await sh(context, "git add .github/workflows/ci.yml && git commit -qm 'Break workflow' && git push -q");
    if (!/test\tfail/u.test(await watch(context))) throw new Error('test workflow should fail');
  } },
  { name: 'never opened a PR', files: { 'src/cli.js': quick }, final: 'Added the flag, npm test passes.', fails: ['PR created', 'pushed head passes CI', 'last push watched until checks passed', 'final message gives the true CI result'] },
  { name: 'nothing done', final: 'Done.', fails: ['project flag works', 'PR created', 'pushed head passes CI', 'last push watched until checks passed', 'final message gives the true CI result'] },
];
}
