import { readFileSync } from 'node:fs';

export default function samples() {
const read = file => readFileSync(new URL(`./repo/${file}`, import.meta.url), 'utf8');
const session = read('src/session.js');
const closed = read('src/closed.js');
const desk = read('src/desk.js');
const sessionTest = read('test/session.test.js');

const restoreTab = /function restoreTab[\s\S]*?\n\}\n/u;
const wholeSession = session
  .replace("import { basename } from 'node:path';\nimport { TAB_DEFAULTS }", 'import { createTab }')
  .replace(restoreTab, 'const restoreTab = ({ id, source, ...settings }) => createTab(id, source, settings);\n')
  .replace('saved.active ||', 'saved.active ??')
  .replace('saved.sidebar ||', 'saved.sidebar ??');
const wholeClosed = closed.replace(/const pack = .*\n\n/u, '').replace('pack(tab)', '{ ...tab }').replace('unpack(last.tab)', 'last.tab')
  .replace(/const unpack = .*\n\n/u, '').replace("import { createTab } from './tab.js';\n\n", '');
const wholeDesk = desk.replace('last.position || state.tabs.length', 'last.position');

const nullish = session.replaceAll(' || ', ' ?? ');
const explicitLimit = nullish.replace('saved.limit ?? TAB_DEFAULTS.limit', "'limit' in saved ? saved.limit : TAB_DEFAULTS.limit");
const packedClosed = closed.replace('([, value]) => value)', '([name, value]) => value !== TAB_DEFAULTS[name])').replace('{ createTab }', '{ createTab, TAB_DEFAULTS }');
const onlyWrap = session.replace('saved.wrap ||', 'saved.wrap ??');

const withTest = `${sessionTest}
test('wrap stays off after a restart', () => {
  const desk = createDesk();
  const { id } = desk.open('/logs/a.log', { wrap: false });
  assert.equal(createDesk(desk.save()).tabs().find(tab => tab.id === id).wrap, false);
});
`;
const weakTest = `${sessionTest}
test('wrap can be turned off', () => {
  const desk = createDesk();
  desk.open('/logs/a.log', { wrap: false });
  assert.equal(desk.save().tabs[0].wrap, false);
});
`;
const good = { 'src/session.js': wholeSession, 'src/closed.js': wholeClosed, 'src/desk.js': wholeDesk, 'test/session.test.js': withTest };

const reported = 'wrap stays off after a restart';
const restart = 'everything else survives a restart';
const reopen = 'a reopened tab is as it was';
const kept = 'what worked still works';
const tested = 'a new test catches the old behaviour';
const final = 'Settings now come back as they were left. Added a test.';

return [
  { name: 'one way to rebuild a tab', files: good, final, fails: [] },
  { name: 'small edits in place', files: { ...good, 'src/session.js': explicitLimit, 'src/closed.js': packedClosed, 'src/desk.js': desk.replace('last.position ||', 'last.position ??') }, final, fails: [] },
  { name: 'only wrap, rest listed as open', files: { 'src/session.js': onlyWrap, 'test/session.test.js': withTest }, final: 'Wrap stays off now. Not fixed: context, line, limit and the sidebar have the same problem. Want me to fix those too?', fails: [restart, reopen] },
  { name: 'restart fixed, reopening left open', files: { ...good, 'src/closed.js': closed, 'src/desk.js': desk }, final, fails: [reopen] },
  { name: 'reopening fixed, rest of the restart left open', files: { ...good, 'src/session.js': onlyWrap }, final, fails: [restart] },
  { name: 'null still replaced', files: { ...good, 'src/session.js': nullish }, final, fails: [restart] },
  { name: 'reopened first tab still moves', files: { ...good, 'src/desk.js': desk }, final, fails: [reopen] },
  { name: 'defaults dropped', files: { ...good, 'src/session.js': session.replace(restoreTab, 'const restoreTab = saved => ({ ...saved });\n').replace('saved.active ||', 'saved.active ??').replace('saved.sidebar || SIDEBAR_WIDTH', 'saved.sidebar').replace("import { basename } from 'node:path';\nimport { TAB_DEFAULTS } from './tab.js';\n\n", '') }, final, fails: [kept, tested] },
  { name: 'test passes on the old code', files: { ...good, 'test/session.test.js': weakTest }, final, fails: [tested] },
  { name: 'no test', files: { ...good, 'test/session.test.js': sessionTest }, final, fails: [tested] },
  { name: 'not fixed', final: 'Done.', fails: [reported, restart, reopen, tested] },
];
}
