import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRules } from '../src/index.js';

const folder = mkdtempSync(join(tmpdir(), 'pathrules-'));
after(() => rmSync(folder, { recursive: true }));

const write = rules => {
  const file = join(folder, 'rules.json');
  writeFileSync(file, JSON.stringify(rules));
  return file;
};
const cli = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('../src/cli.js', import.meta.url)), ...args], { encoding: 'utf8' });

test('names the rule that is wrong', () => {
  assert.throws(() => loadRules(write([{ path: '/a' }])), /rule 1 has no id/);
  assert.throws(() => loadRules(write([{ id: 'a', path: 'a' }])), /rule "a" needs a path/);
  assert.throws(() => loadRules(write([{ id: 'a', path: '/a', priority: 'high' }])), /bad priority/);
});

test('prints the rule for a path', () => {
  const file = write([{ id: 'a', path: '/a/*' }]);
  assert.equal(cli(file, '/a/1').stdout, '{"id":"a","path":"/a/*"}\n');
  const missing = cli(file, '/b');
  assert.equal(missing.stdout, 'no rule for /b\n');
  assert.equal(missing.status, 1);
});
