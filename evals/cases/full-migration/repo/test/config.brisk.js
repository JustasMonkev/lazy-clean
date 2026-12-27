import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, suite, test } from '#brisk';
import { loadConfig } from '../src/index.js';

const known = ['bare-url', 'line-length'];

suite('loadConfig', () => {
  test('has no settings without a file', ({ tmp }) => {
    check.same(loadConfig(tmp, known), {});
  });

  test('reads the rule settings', ({ tmp }) => {
    writeFileSync(join(tmp, 'docnit.json'), '{ "rules": { "bare-url": false } }');
    check.same(loadConfig(tmp, known), { 'bare-url': false });
  });

  test('names a rule that does not exist', ({ tmp }) => {
    writeFileSync(join(tmp, 'docnit.json'), '{ "rules": { "bare-urls": false } }');
    check.throws(() => loadConfig(tmp, known), 'unknown rule "bare-urls"');
  });

  test('says when the file is not JSON', ({ tmp }) => {
    writeFileSync(join(tmp, 'docnit.json'), '{ rules }');
    check.throws(() => loadConfig(tmp, known), 'docnit.json is not valid JSON');
  });
});
