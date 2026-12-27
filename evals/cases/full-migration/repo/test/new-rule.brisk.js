import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, suite, test } from '#brisk';

const script = fileURLToPath(new URL('../scripts/new-rule.js', import.meta.url));
const newRule = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

suite('new-rule', () => {
  test('writes the rule and its test', ({ tmp }) => {
    check.is(newRule('no-tabs', '--dir', tmp).status, 0);
    check.same(readdirSync(tmp).sort(), ['no-tabs.brisk.js', 'no-tabs.js']);
    check.ok(readFileSync(join(tmp, 'no-tabs.brisk.js'), 'utf8').includes("suite('no-tabs'"));
  });

  test('does not replace a rule', ({ tmp }) => {
    newRule('no-tabs', '--dir', tmp);
    const again = newRule('no-tabs', '--dir', tmp);
    check.is(again.status, 1);
    check.ok(again.stderr.includes('no-tabs.js already exists'));
  });

  test('refuses a name that is not kebab-case', ({ tmp }) => {
    check.is(newRule('NoTabs', '--dir', tmp).status, 1);
    check.same(readdirSync(tmp), []);
  });
});
