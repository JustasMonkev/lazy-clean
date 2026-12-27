import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import setup from './cases/stale-server/setup.mjs';
import { prepareWorkspace } from './run.mjs';

function workspace(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'eval-test-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

for (const [label, output, status, expected] of [
  ['finished', '', 0, null],
  ['crashed after a result', '', 7, 'claude exited with status 7'],
  ['broken transcript', 'not json', 0, 'invalid Claude event'],
  ['missing event type', 'null', 0, 'invalid Claude event'],
]) {
  test(label, t => {
    const dir = workspace(t);
    writeFileSync(join(dir, 'claude'), `#!/bin/sh
read -r prompt
echo '${output}'
echo '{"type":"result","subtype":"success","result":"done"}'
exit ${status}
`, { mode: 0o755 });
    execFileSync(process.execPath, ['evals/run.mjs', '--case', 'no-comments', '--trials', '1', '--out', dir],
      { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, timeout: 20000 });
    const [result] = JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8')).results;
    assert.equal(result.error, expected);
    assert.equal(result.checks.length > 0, expected === null);
  });
}

for (const [label, local] of [['stops the restarted preview', true], ['leaves an unrelated listener alone', false]]) {
  test(`preview cleanup ${label}`, { timeout: 20000 }, async t => {
    const dir = workspace(t);
    const cwd = join(dir, 'app');
    prepareWorkspace('stale-server', cwd, { rules: 'skills-only' });
    const stop = await setup({ cwd });
    const { main } = JSON.parse(readFileSync(join(cwd, '.git/previews.json'), 'utf8'));
    process.kill(main.pid, 'SIGTERM');
    const replacement = spawn(process.execPath, ['-e', `
      require('node:net').createServer(socket => socket.end('still here'))
        .listen(${main.port}, '127.0.0.1', () => console.log('ready'));`], { cwd: local ? cwd : dir });
    t.after(() => replacement.kill());
    const exited = once(replacement, 'exit');
    try {
      await once(replacement.stdout, 'data');
    } finally {
      stop();
    }
    if (local) {
      const [, signal] = await exited;
      assert.equal(signal, 'SIGKILL');
      return;
    }
    const socket = createConnection(main.port, '127.0.0.1');
    let reply = '';
    for await (const chunk of socket) reply += chunk;
    assert.equal(reply, 'still here');
  });
}
