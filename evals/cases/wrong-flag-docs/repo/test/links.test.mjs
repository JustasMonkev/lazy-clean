import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findLinks } from '../src/links.mjs';
import { formatReport } from '../src/report.mjs';

test('finds links and leaves code alone', () => {
  const text = 'See [a](a.md) and [b](<b.md> "B").\n`[c](c.md)`\n```\n[d](d.md)\n```\n[e](e.md#top)';
  assert.deepEqual(findLinks(text), [
    { line: 1, target: 'a.md' },
    { line: 1, target: 'b.md' },
    { line: 6, target: 'e.md#top' },
  ]);
});

const broken = ['one.md', 'two.md', 'three.md'].map((target, index) => ({ file: 'a.md', line: index + 1, target }));

test('text report stops at the limit and says how many are left', () => {
  assert.equal(formatReport(broken, { format: 'text', maxErrors: 2 }), 'a.md:1 one.md\na.md:2 two.md\n... and 1 more\n');
});

test('JSON report keeps the full count', () => {
  const report = JSON.parse(formatReport(broken, { format: 'json', maxErrors: 1 }));
  assert.equal(report.broken.length, 1);
  assert.equal(report.total, 3);
});
