import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/commands/run.mjs';
import { watch } from '../src/commands/watch.mjs';

const options = { ext: ['md'], format: 'text', maxErrors: Infinity };

function fakeIo() {
  const io = { out: '', err: '' };
  io.stdout = { write: text => { io.out += text; } };
  io.stderr = { write: text => { io.err += text; } };
  return io;
}

test('run reports what the check found', async () => {
  const io = fakeIo();
  const asked = [];
  const code = await run(['docs'], options, io, {
    cwd: '/work',
    resolve: (paths, settings) => { asked.push([paths, settings.ext]); return ['docs/a.md']; },
    check: (cwd, files) => files.map(file => ({ file, line: 4, target: 'gone.md' })),
  });
  assert.equal(code, 1);
  assert.equal(io.out, 'docs/a.md:4 gone.md\n');
  assert.deepEqual(asked, [[['docs'], ['md']]]);
});

test('run is happy when nothing is broken', async () => {
  const io = fakeIo();
  assert.equal(await run(['docs'], options, io, { resolve: () => ['docs/a.md'], check: () => [] }), 0);
  assert.equal(io.out, 'no broken links\n');
});

test('watch checks everything first and then only what changed', async () => {
  const stop = new AbortController();
  const snapshots = [new Map([['a.md', 1], ['b.md', 1]]), new Map([['a.md', 1], ['b.md', 2]]), new Map([['a.md', 1], ['b.md', 2]])];
  const calls = [];
  await watch(['docs'], options, fakeIo(), {
    signal: stop.signal,
    snapshot: () => snapshots.shift(),
    wait: async () => { if (snapshots.length === 1) stop.abort(); },
    first: async paths => { calls.push(['all', paths]); },
    recheck: async files => { calls.push(['changed', files]); },
  });
  assert.deepEqual(calls, [['all', ['docs']], ['changed', ['b.md']]]);
});
