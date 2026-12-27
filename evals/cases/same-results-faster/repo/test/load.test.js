import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JournalError, loadJournal, mergeEntries, parseJournal } from '../src/index.js';
import { sampleJournal } from '../bench/sample.js';

test('reads the header and the entries', () => {
  const journal = parseJournal('@journal v3 device=tablet-12\n{"id": 1, "kind": "repair"}\n{"id": 2, "kind": "reading"}\n');
  assert.equal(journal.version, 'v3');
  assert.equal(journal.device, 'tablet-12');
  assert.deepEqual(journal.entries, [
    { line: 2, fields: { id: 1, kind: 'repair' } },
    { line: 3, fields: { id: 2, kind: 'reading' } },
  ]);
});

test('reads nested values', () => {
  const { entries } = parseJournal('{"id": 1, "place": {"name": "barn", "sector": 4}, "tags": ["a", "b"], "open": true}');
  assert.deepEqual(entries[0].fields, { id: 1, place: { name: 'barn', sector: 4 }, tags: ['a', 'b'], open: true });
});

test('reads bare keys and values', () => {
  const { entries } = parseJournal('{id: 1, note: loose hinge, open: yes}');
  assert.deepEqual(entries[0].fields, { id: 1, note: 'loose hinge', open: true });
});

test('a later entry with the same id updates the first one', () => {
  const merged = mergeEntries([
    { line: 1, fields: { id: 1, kind: 'repair', tags: ['a'] } },
    { line: 2, fields: { id: 2, kind: 'reading' } },
    { line: 3, fields: { id: 1, kind: 'delivery', tags: ['a', 'b'] } },
  ]);
  assert.deepEqual(merged, [
    { line: 1, fields: { id: 1, kind: 'delivery', tags: ['a', 'b'] }, revisions: 2 },
    { line: 2, fields: { id: 2, kind: 'reading' }, revisions: 1 },
  ]);
});

test('follows references to the first entry of a thread', () => {
  const { entries } = loadJournal('{"id": 1}\n{"id": 2, "ref": 1}\n{"id": 3, "ref": 2}\n');
  assert.deepEqual(entries.map(({ depth, root }) => [depth, root]), [[0, 1], [1, 1], [2, 1]]);
});

test('says where a broken entry is', () => {
  assert.throws(() => parseJournal('{"id": 1}\n{"id" 2, : 3}'), error => {
    assert.ok(error instanceof JournalError);
    assert.equal(error.line, 2);
    return true;
  });
});

test('loads a generated journal', () => {
  const { entries } = loadJournal(sampleJournal(120));
  assert.ok(entries.length > 80);
  assert.ok(entries.some(entry => entry.revisions > 1));
});
