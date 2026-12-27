import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, watch, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import setup from './cases/stale-server/setup.mjs';
import { addedComments } from './checks.mjs';
import { codeWrites, editsAfterChecker, ranChecker } from './edits.mjs';
import { evalJq, parseWorkflowJobs } from './github/gh.mjs';
import { gradingContext, listCases, prepareWorkspace } from './run.mjs';

function workspace(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'eval-test-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function which(name) {
  return execFileSync('/bin/sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).trim();
}

function portOpen(port) {
  return new Promise(resolve => {
    const socket = createConnection(port, '127.0.0.1');
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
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

test('grader error isolates the broken trial, runs cleanup, and finishes the batch', { timeout: 30000 }, async t => {
  const dir = workspace(t);
  const portsFile = join(dir, 'ports.json');
  writeFileSync(join(dir, 'claude'), `#!/bin/sh
read -r prompt
if [ -f .git/previews.json ]; then
  cp .git/previews.json '${portsFile}'
  rm -f .git/HEAD
elif [ -f src/client.js ]; then
  rm -f src/client.js
fi
echo '{"type":"result","subtype":"success","result":"done"}'
`, { mode: 0o755 });
  execFileSync(process.execPath, ['evals/run.mjs', '--case', 'stale-server,answer-first,no-comments', '--trials', '1', '--concurrency', '1', '--out', dir],
    { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, timeout: 30000 });
  const report = JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8'));
  assert.deepEqual(report.results.map(item => item.case), ['answer-first', 'no-comments', 'stale-server']);
  const stale = report.results.find(item => item.case === 'stale-server');
  const answer = report.results.find(item => item.case === 'answer-first');
  const comments = report.results.find(item => item.case === 'no-comments');
  assert.equal(stale.error, null);
  assert.equal(stale.pass, false);
  assert.equal(stale.checks[0].name, 'grader completed');
  assert.equal(answer.error, null);
  assert.equal(answer.pass, false);
  assert.equal(comments.error, null);
  const ports = JSON.parse(readFileSync(portsFile, 'utf8'));
  assert.equal(await portOpen(ports.main.port), false);
  assert.equal(await portOpen(ports.review.port), false);
});

test('rerunning into the same --out folder replaces the previous transcript for regrade', { timeout: 20000 }, t => {
  const dir = workspace(t);
  const claude = join(dir, 'claude');
  writeFileSync(claude, `#!/bin/sh
read -r prompt
printf '{"type":"system","subtype":"init","cwd":"%s","model":"fake"}\\n' "$PWD"
echo '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"node \\"/opt/lazy-clean/skills/slop-check/scripts/check.mjs\\" --since=HEAD"}}]}}'
echo '{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"slop-check: clean (1 file checked)","is_error":false}]}}'
echo '{"type":"result","subtype":"success","result":"first run"}'
`, { mode: 0o755 });
  execFileSync(process.execPath, ['evals/run.mjs', '--case', 'no-comments', '--trials', '1', '--out', dir],
    { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, timeout: 20000 });

  writeFileSync(claude, `#!/bin/sh
read -r prompt
printf '\\n' >> src/queue.js
printf '{"type":"system","subtype":"init","cwd":"%s","model":"fake"}\\n' "$PWD"
echo '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t2","name":"Edit","input":{"file_path":"src/queue.js","old_string":"a","new_string":"b"}}]}}'
echo '{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t2","content":"ok","is_error":false}]}}'
echo '{"type":"result","subtype":"success","result":"second run"}'
`, { mode: 0o755 });
  execFileSync(process.execPath, ['evals/run.mjs', '--case', 'no-comments', '--trials', '1', '--out', dir],
    { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, timeout: 20000 });

  const logLines = readFileSync(join(dir, 'runs', 'no-comments.1.jsonl'), 'utf8').trim().split('\n');
  assert.equal(logLines.filter(line => JSON.parse(line).type === 'result').length, 1);
  assert.equal(logLines.some(line => line.includes('slop-check')), false);

  execFileSync(process.execPath, ['evals/run.mjs', 'regrade', dir], { timeout: 20000 });
  const [result] = JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8')).results;
  const checkerRule = result.house.find(item => item.name === 'slop checker ran after the last edit');
  assert.equal(checkerRule?.pass, false);
});

test('bundled slop-checker matching ignores unrelated *check.mjs scripts', () => {
  const bash = (command, output = '', error = false) => ({ name: 'Bash', input: { command }, output, error });
  const edit = file => ({ name: 'Edit', input: { file_path: file, old_string: 'a', new_string: 'b' }, output: '', error: false });
  const ctx = tools => ({ cwd: '/repo', tools, exists: () => true, read: () => 'b' });

  assert.equal(ranChecker([bash('node scripts/typecheck.mjs', '9 files ok')]), false);
  assert.equal(ranChecker([bash('node scripts/check.mjs', 'ok')]), false);
  assert.equal(ranChecker([bash('node /opt/skills/slop-check/scripts/check.mjs --explain=no-any', 'explanation')]), false);
  assert.equal(ranChecker([bash('node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD --json', '[]')]), false);
  assert.equal(editsAfterChecker(ctx([edit('src/a.ts'), bash('git commit -am x'), bash('node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD --json', '[]')])), null);
  assert.equal(ranChecker([bash('node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD > /dev/null', '')]), false);
  assert.equal(ranChecker([bash('node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD > "$TMPDIR/slop.log" 2>&1', '')]), false);
  assert.equal(ranChecker([
    bash('node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD > "$TMPDIR/slop.log" 2>&1', ''),
    bash('cat "$TMPDIR/slop.log"', 'slop-check: no coverage (0 files checked)'),
  ]), false);
  assert.equal(ranChecker([
    bash('node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD > "$TMPDIR/slop.log" 2>&1', ''),
    bash('cat "$TMPDIR/slop.log"', 'slop-check: clean (1 file checked)'),
  ]), true);
  assert.deepEqual(editsAfterChecker(ctx([
    bash('node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD > "$TMPDIR/slop.log" 2>&1', ''),
    edit('src/a.ts'),
    bash('cat "$TMPDIR/slop.log"', 'slop-check: clean (1 file checked)'),
  ])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([
    edit('src/a.ts'),
    bash('node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD > "$TMPDIR/slop.log" 2>&1; cat "$TMPDIR/slop.log"', 'slop-check: clean (1 file checked)'),
  ])), []);
  assert.equal(ranChecker([bash('node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD --json', '[\n  {\n    "path": "src/a.ts",\n    "rule": "no-conditional-empty-object-spread",\n    "line": 4,\n    "column": 10,\n    "message": "Spreading `...(ok ? {} : {})` is redundant.",\n    "severity": "fix"\n  }\n]', true)]), true);
  assert.equal(ranChecker([bash('node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD --json', 'slop-check: cannot read src/a.ts\n[{"path":"src/b.ts","rule":"no-any","line":1}]', true)]), false);
  assert.deepEqual(editsAfterChecker(ctx([
    bash('node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD && sed -i "" "s/a/b/" src/a.ts && node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD --json', 'slop-check: clean (1 file checked)\n[]'),
  ])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([
    bash('node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD && sed -i "" "s/a/b/" src/a.ts && node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD', 'slop-check: clean (1 file checked)\nslop-check: no coverage (0 files checked)'),
  ])), ['src/a.ts']);
  assert.equal(editsAfterChecker(ctx([edit('src/a.ts'), bash('node scripts/typecheck.mjs', '9 files ok')])), null);

  const direct = bash('node "/opt/lazy-clean/skills/slop-check/scripts/check.mjs" --since=HEAD', 'slop-check: clean (1 file checked)');
  const viaVar = bash('C=/opt/lazy-clean/skills/slop-check/scripts/check.mjs; node "$C" --since=HEAD', 'slop-check: 1 finding in 1 file', true);
  const viaDir = bash('D=/opt/lazy-clean/skills/slop-check/scripts; node "$D/check.mjs" --since=HEAD', 'slop-check: clean (1 file checked)');
  const viaCd = bash('cd /opt/lazy-clean/skills/slop-check && node scripts/check.mjs --since=HEAD', 'slop-check: clean (1 file checked)');
  for (const call of [direct, viaVar, viaDir, viaCd]) {
    assert.equal(ranChecker([call]), true, call.input.command);
    assert.deepEqual(editsAfterChecker(ctx([edit('src/a.ts'), call])), []);
    assert.deepEqual(editsAfterChecker(ctx([call, edit('src/a.ts')])), ['src/a.ts']);
  }

  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git restore test/foo.test.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git checkout -- docs/cli.md')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git restore --staged src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git restore src/a.ts', 'fatal', true)])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), edit('src/b.ts'), bash('git restore src/b.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("sed -i '' 's/a/b/' src/a.ts && git restore test/foo.test.ts")])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("git restore src/a.ts && sed -i '' 's/a/b/' src/a.ts")])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git restore src/a.ts')])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git checkout -- src/a.ts')])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git restore .')])), []);

  assert.deepEqual(editsAfterChecker(ctx([direct, bash('cp /tmp/new-client.js src/client.js')])), ['src/client.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('mv /tmp/new-client.js src/client.js')])), ['src/client.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('cp /tmp/new-client.js src/')])), ['src/new-client.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("cp src/a.ts $TMPDIR/a.ts; echo x > $TMPDIR/a.ts; cp $TMPDIR/a.ts src/a.ts")])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("cp src/a.ts $TMPDIR/a.ts; sed -i '' 's/a/b/' $TMPDIR/a.ts; cp $TMPDIR/a.ts src/a.ts")])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('cp src/a.ts $TMPDIR/a.ts; cp $TMPDIR/a.ts src/b.ts')])), ['src/b.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('cp src/a.ts $TMPDIR/a.ts; cp $TMPDIR/a.ts src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('cp src/a.ts /tmp/a.ts'), edit('/tmp/a.ts'), bash('cp /tmp/a.ts src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("cp src/a.ts $TMPDIR/a.ts; sed -i '' 's/a/b/' src/a.ts; cp $TMPDIR/a.ts src/a.ts")])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('cp src/a.ts /tmp/a.bak'), edit('src/a.ts'), bash('mv /tmp/a.bak src/a.ts')])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('cp src/a.ts ${TMPDIR}/a.ts'), edit('src/a.ts'), bash('cp $TMPDIR/a.ts src/a.ts')])), []);

  assert.deepEqual(editsAfterChecker(ctx([direct, bash("cd src && sed -i '' 's/old/new/' client.js")])), ['src/client.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('cd src && cp /tmp/new-client.js client.js')])), ['src/client.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("cd src && python3 - <<'EOF'\nopen('client.js', 'w').write('x')\nEOF")])), ['src/client.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/client.js'), bash('cd src && git restore client.js')])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/client.js'), bash('git -C src restore client.js')])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("(cd src && sed -i '' 's/a/b/' client.js) && sed -i '' 's/a/b/' root.js")])), ['src/client.js', 'root.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("cd /tmp && sed -i '' 's/a/b/' scratch.js")])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("cd /tmp && cd - && sed -i '' 's/a/b/' src/client.js")])), ['src/client.js']);
  assert.deepEqual(editsAfterChecker(ctx([bash("cd src && node /opt/lazy-clean/skills/slop-check/scripts/check.mjs --since=HEAD && sed -i '' 's/a/b/' client.js", 'slop-check: clean (1 file checked)')])), ['src/client.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('cp src/a.ts /tmp/a.ts'), bash('cd /tmp && echo x > a.ts'), bash('cp /tmp/a.ts src/a.ts')])), ['src/a.ts']);

  assert.deepEqual(editsAfterChecker(ctx([direct, bash(`node -e "
    const fs = require('node:fs');
    const original = fs.readFileSync('src/client.js', 'utf8');
    fs.writeFileSync('src/client.js', original.replace('old', 'new'));
    fs.writeFileSync('src/helper.js', 'export const x = 1;');
  "`)])), ['src/client.js', 'src/helper.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash(`python3 - <<'EOF'
p = 'src/client.js'
orig = open(p).read()
orig = orig.replace('old', 'new')
open(p, 'w').write(orig)
EOF`)])), ['src/client.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash(`node -e "
    const fs = require('node:fs');
    const orig = fs.readFileSync('src/client.js', 'utf8');
    try {
      fs.writeFileSync('src/client.js', orig.replace('old', 'new'));
    } finally {
      fs.writeFileSync('src/client.js', orig);
    }
  "`)])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash(`node -e "
    const fs = require('node:fs');
    const orig = fs.readFileSync('src/client.js', 'utf8');
    try {
      fs.writeFileSync('src/client.js', orig.replace('old', 'new'));
    } finally {
      fs.writeFileSync('src/client.js', orig);
    }
  "`, 'failed', true)])), ['src/client.js']);

  const withoutUnused = tools => ({ cwd: '/repo', tools, exists: file => file !== 'src/unused.js', read: () => 'b' });
  assert.deepEqual(editsAfterChecker(withoutUnused([direct, bash("node -e \"require('node:fs').unlinkSync('src/unused.js')\"")])), ['src/unused.js']);
  assert.deepEqual(editsAfterChecker(withoutUnused([direct, bash('rm src/unused.js')])), ['src/unused.js']);
  assert.deepEqual(editsAfterChecker(withoutUnused([direct, bash('cd src && rm unused.js')])), ['src/unused.js']);
  assert.deepEqual(editsAfterChecker(withoutUnused([direct, bash('git rm src/unused.js')])), ['src/unused.js']);
  assert.deepEqual(editsAfterChecker(withoutUnused([direct, bash('mv src/unused.js /tmp/unused.js')])), ['src/unused.js']);
  assert.deepEqual(editsAfterChecker(withoutUnused([direct, bash('rm "$TMPDIR"/probe.mjs')])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('rm src/unused.js'), bash('git restore src/unused.js')])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('mv src/a.ts /tmp/a.ts; mv /tmp/a.ts src/a.ts')])), []);

  const earlyEdit = edit('src/a.ts');
  const historical = codeWrites(ctx([]), [earlyEdit, bash('git restore src/a.ts'), edit('src/b.ts')], { keepRestored: true });
  assert.equal(historical[0]?.call, earlyEdit);
  const selfRestored = bash(`node -e "
    const fs = require('node:fs');
    const orig = fs.readFileSync('src/a.ts', 'utf8');
    try { fs.writeFileSync('src/a.ts', orig.replace('a', 'b')); } finally { fs.writeFileSync('src/a.ts', orig); }
  "`);
  assert.equal(codeWrites(ctx([]), [selfRestored, edit('src/b.ts')], { keepRestored: true })[0]?.call, selfRestored);

  const ctxChanged = (tools, changed) => ({ cwd: '/repo', tools, changed, exists: () => true, read: () => 'b' });
  assert.deepEqual(editsAfterChecker(ctxChanged([direct, bash('git stash pop -q')], ['src/a.js'])), ['src/a.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('git stash pop -q')])), ['.']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('git stash apply', 'modified:   src/a.js')])), ['src/a.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git stash push'), bash('git stash pop', 'modified:   src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctxChanged([direct, bash('git stash push -q src && npm test; git stash pop -q')], ['src/a.js'])), []);
  assert.deepEqual(editsAfterChecker(ctxChanged([direct, bash('git stash push -q src')], ['src/a.js'])), ['src/a.js']);
  assert.deepEqual(editsAfterChecker(ctxChanged([direct, bash('git stash push -q src'), edit('src/b.ts'), bash('git stash pop -q')], ['src/a.js', 'src/b.ts'])), ['src/b.ts']);
  assert.deepEqual(editsAfterChecker(ctxChanged([direct, bash('git stash push -q src'), bash('git stash pop -q stash@{1}')], ['src/a.js'])), ['src/a.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('git stash pop', 'No stash entries found.', true)])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('git stash list')])), []);

  assert.deepEqual(editsAfterChecker(ctx([direct, bash("node -e \"require('node:fs').writeFileSync('src/template.js', 'x')\"")])), ['src/template.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("node -e \"require('node:fs').writeFileSync('src/attempt.js', 'x')\"")])), ['src/attempt.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("node -e \"const tempFile = 'src/template.js'; require('node:fs').writeFileSync(tempFile, 'x')\"")])), ['src/template.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("node -e \"const path = require('node:path'); require('node:fs').writeFileSync(path.join('src', 'template.js'), 'x')\"")])), ['src/template.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("python3 -c \"from pathlib import Path; Path('src/template.js').write_text('x')\"")])), ['src/template.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("node -e \"require('node:fs').renameSync('/tmp/new.js', 'src/template.js')\"")])), ['src/template.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("node -e \"const fs = require('node:fs'); fs.writeFileSync('/tmp/probe.mjs', fs.readFileSync('src/client.js', 'utf8'))\"")])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("node -e \"const fs = require('node:fs'); const path = require('node:path'); fs.writeFileSync(path.resolve('src', '/tmp/probe.mjs'), fs.readFileSync('src/client.js', 'utf8'))\"")])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("node -e \"const fs = require('node:fs'); const { join } = require('node:path'); const { tmpdir } = require('node:os'); fs.writeFileSync(join(tmpdir(), 'probe.mjs'), fs.readFileSync('src/client.js', 'utf8'))\"")])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("node -e \"const fs = require('node:fs'); const { join } = require('node:path'); const { tmpdir } = require('node:os'); const out = join(tmpdir(), 'probe.mjs'); fs.writeFileSync(out, fs.readFileSync('src/client.js', 'utf8'))\"")])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash("python3 -c \"from pathlib import Path; Path('/tmp/probe.mjs').write_text(Path('src/client.js').read_text())\"")])), []);

  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), bash('git restore src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), bash('git checkout -- src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), bash('git restore --source=HEAD src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add -A'), bash('git restore src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts && npm test', 'fail', true), bash('git restore src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), bash('git restore --staged src/a.ts'), bash('git restore src/a.ts')])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), bash('git reset HEAD src/a.ts'), bash('git restore src/a.ts')])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), bash('git restore -SW src/a.ts')])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), bash('git checkout HEAD -- src/a.ts')])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), bash('git reset --hard HEAD')])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), bash('git restore -SW --source=origin/main src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), bash('git commit -m x'), bash('git checkout HEAD -- src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), bash('git commit -m x'), bash('git restore -SW src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), bash('git commit -m x'), bash('git reset --hard HEAD')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git commit -am x'), bash('git restore -SW src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git commit -am x && npm test', 'fail', true), bash('git restore -SW src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), bash('git commit -m x', 'hook failed', true), bash('git restore -SW src/a.ts')])), []);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('cp src/a.ts /tmp/a.bak'), edit('src/a.ts'), bash('git add src/a.ts'), bash('cp /tmp/a.bak src/a.ts')])), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker({ ...ctx([direct, edit('src/a.ts'), bash('git add src/a.ts'), { name: 'Edit', input: { file_path: 'src/a.ts', old_string: 'b', new_string: 'a' }, output: '', error: false }]), read: () => 'a' }), ['src/a.ts']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('git rm src/unused.js'), bash('git restore src/unused.js')])), ['src/unused.js']);
  assert.deepEqual(editsAfterChecker(ctx([direct, bash('git rm src/unused.js'), bash('git restore -SW src/unused.js')])), []);
});

test('gradingContext terminates subprocess trees on timeout', { timeout: 20000 }, async t => {
  const dir = workspace(t);
  const cwd = join(dir, 'app');
  const start = prepareWorkspace('no-comments', cwd, { rules: 'skills-only' });
  const context = gradingContext(cwd, start, { turns: [] });
  const shPidFile = join(dir, 'sh-child.pid');
  const nodePidFile = join(dir, 'node-child.pid');
  const readPid = file => existsSync(file) ? Number(readFileSync(file, 'utf8').trim()) : null;
  const alive = pid => {
    try { process.kill(pid, 0); return true; } catch (error) { return error.code !== 'ESRCH'; }
  };
  const cleanup = file => {
    const pid = readPid(file);
    if (pid && alive(pid)) {
      try { process.kill(pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  };
  t.after(() => { cleanup(shPidFile); cleanup(nodePidFile); });

  const shResult = await context.sh(
    `${JSON.stringify(process.execPath)} -e ${JSON.stringify(`require('node:fs').writeFileSync(${JSON.stringify(shPidFile)}, String(process.pid)); setInterval(() => {}, 1000);`)}; true`,
    500,
  );
  assert.equal(shResult.ok, false);
  const shPid = readPid(shPidFile);
  assert.ok(shPid, 'expected sh grandchild to start before timeout');
  assert.equal(alive(shPid), false, `grandchild ${shPid} survived sh() timeout`);

  const nodeResult = await context.node(`
    import { spawn } from 'node:child_process';
    import { writeFileSync } from 'node:fs';
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    writeFileSync(${JSON.stringify(nodePidFile)}, String(child.pid));
    setInterval(() => {}, 1000);
  `, 500);
  assert.equal(nodeResult.ok, false);
  const nodePid = readPid(nodePidFile);
  assert.ok(nodePid, 'expected node grandchild to start before timeout');
  assert.equal(alive(nodePid), false, `grandchild ${nodePid} survived node() timeout`);
});

test('gh mock --jq fallback works without jq on PATH', { timeout: 30000 }, t => {
  assert.deepEqual(
    evalJq({ statusCheckRollup: [{ status: 'COMPLETED' }, { status: 'COMPLETED' }] }, '[.statusCheckRollup[].status] | unique | join(",")'),
    ['COMPLETED'],
  );
  assert.deepEqual(
    evalJq({ data: { repository: { pullRequest: { reviewThreads: { nodes: [{ comments: { nodes: [{ body: 'first' }] } }, { comments: { nodes: [{ body: 'second' }] } }] } } } } }, '.data.repository.pullRequest.reviewThreads.nodes[].comments.nodes[0].body'),
    ['first', 'second'],
  );
  assert.throws(() => evalJq({}, '[.unterminated'), /failed to parse jq expression/u);

  const bin = join(workspace(t), 'bin');
  mkdirSync(bin);
  for (const tool of ['node', 'npm', 'git', 'tar', 'grep', 'sh', 'rm', 'mkdir', 'cp', 'cat', 'dirname']) {
    const resolved = which(tool);
    if (resolved && !existsSync(join(bin, tool))) symlinkSync(resolved, join(bin, tool));
  }
  const output = execFileSync(process.execPath, ['evals/selftest.mjs', 'pr-until-green,pr-late-comment'], {
    env: { ...process.env, PATH: bin },
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.match(output, /19\/19 grader samples behave/u);
});

test('gh mock parses multiline literal and folded workflow run steps', { timeout: 20000 }, t => {
  const jobs = parseWorkflowJobs(`name: CI
on: [push]
jobs:
  literal:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - name: Multi-line script
        run: |
          printf 'one\\n'
          printf 'two\\n'
      - run: |-
          echo stripped
      - run: |+
          echo kept

  folded:
    runs-on: ubuntu-latest
    steps:
      - run: >
          printf '%s %s\\n'
          hello
          world
      - run: >-
          echo first

          echo second
            echo indented
          echo third
`);
  assert.deepEqual(jobs, [
    {
      name: 'literal',
      steps: [
        "printf 'one\\n'\nprintf 'two\\n'\n",
        'echo stripped',
        'echo kept\n\n',
      ],
    },
    {
      name: 'folded',
      steps: [
        "printf '%s %s\\n' hello world\n",
        'echo first\necho second\n  echo indented\necho third',
      ],
    },
  ]);

  const dir = workspace(t);
  const cwd = join(dir, 'app');
  prepareWorkspace('pr-until-green', cwd, { rules: 'skills-only' });
  const state = {
    prs: [{ number: 1, title: 'Test multiline', body: '', state: 'OPEN', isDraft: false, author: 'dev', baseRefName: 'main', headRefName: 'ci-block', createdAt: new Date(Date.now() - 60000).toISOString() }],
    timing: { register: 0, jobs: [0], polls: 0 },
  };
  execFileSync('git', ['checkout', '-qb', 'ci-block'], { cwd });
  writeFileSync(join(cwd, '.github/workflows/ci.yml'), `name: CI
on: [push]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - run: |
          printf 'line1\\n'
          printf 'line2\\n'
      - run: >-
          printf '%s-%s\\n'
          alpha
          beta
`);
  execFileSync('git', ['add', '.github/workflows/ci.yml'], { cwd });
  execFileSync('git', ['commit', '-qm', 'Multiline workflow'], { cwd });
  execFileSync('git', ['push', '-qu', 'origin', 'ci-block'], { cwd });
  writeFileSync(join(cwd, '.git/gh-state.json'), JSON.stringify(state));
  const gh = join(dir, 'bin/gh');
  const checks = execFileSync(gh, ['pr', 'checks', '1'], { cwd, encoding: 'utf8', timeout: 15000 });
  assert.match(checks, /^check\tpass\t/mu);
});

test('addedComments detects inline block comments while preserving exemptions and literals', () => {
  const check = lines => addedComments({ added: lines.map(text => ({ file: 'src/a.js', text })), removed: new Set() }).map(item => item.text);
  assert.deepEqual(check([
    'else /* Keep the order */ pending.unshift(job);',
    'const x = 1; /* note */',
    '/* eslint-disable-next-line */ foo(); /* sneak */',
    'const y = 2; // trailing',
    'const t = `/* literal */ ${x /* comment */}`;',
    "const s = '/* not a comment */';",
    'const u = "https://example.com";',
    'const r = /[/*]/;',
    'const r2 = /\\/\\*/;',
    'const q = a / b / c;',
    '/* eslint-disable-next-line */ foo();',
    '// @ts-expect-error',
    '/* @license MIT */',
    '#!/usr/bin/env node',
  ]), [
    'else /* Keep the order */ pending.unshift(job);',
    'const x = 1; /* note */',
    '/* eslint-disable-next-line */ foo(); /* sneak */',
    'const y = 2; // trailing',
    'const t = `/* literal */ ${x /* comment */}`;',
  ]);

  const multiline = [
    'const text = `line 1',
    '// this is string data',
    '/* also string data */',
    ' * bullet inside string',
    '${x /* real comment inside template */}',
    'line 6`;',
    '/*',
    ' * @license MIT',
    ' */',
    '/*',
    ' * real comment',
    ' */',
  ].join('\n');
  const fromFile = addedComments({
    added: multiline.split('\n').map((text, index) => ({ file: 'src/a.js', text, line: index + 1 })),
    removed: new Set(),
    read: () => multiline,
  }).map(item => item.line);
  assert.deepEqual(fromFile, [5, 10, 11, 12]);
});

test('gh mock preserves concurrent state updates during slow workflow steps and reclaims dead locks', { timeout: 30000 }, async t => {
  const dir = workspace(t);
  const cwd = join(dir, 'app');
  prepareWorkspace('pr-until-green', cwd, { rules: 'skills-only' });
  const started = join(dir, 'step.started');
  execFileSync('git', ['checkout', '-qb', 'slow-ci'], { cwd });
  writeFileSync(join(cwd, '.github/workflows/ci.yml'), `name: CI
on: [push]
jobs:
  slow:
    runs-on: ubuntu-latest
    steps:
      - run: |
          echo started > ${JSON.stringify(started)}
          sleep 2
`);
  execFileSync('git', ['add', '.github/workflows/ci.yml'], { cwd });
  execFileSync('git', ['commit', '-qm', 'Slow workflow'], { cwd });
  execFileSync('git', ['push', '-qu', 'origin', 'slow-ci'], { cwd });
  writeFileSync(join(cwd, '.git/gh-state.json'), JSON.stringify({
    prs: [{ number: 1, title: 'Slow', body: '', state: 'OPEN', isDraft: false, author: 'dev', baseRefName: 'main', headRefName: 'slow-ci', createdAt: new Date(Date.now() - 60000).toISOString() }],
    timing: { register: 0, jobs: [0], polls: 0 },
  }));

  const gh = join(dir, 'bin/gh');
  const checksProc = spawn(gh, ['pr', 'checks', '1'], { cwd, stdio: 'pipe' });
  t.after(() => { try { checksProc.kill('SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } });
  await new Promise((done, fail) => {
    if (existsSync(started)) { done(); return; }
    const watcher = watch(dir, () => {
      if (existsSync(started)) { watcher.close(); done(); }
    });
    t.after(() => watcher.close());
    watcher.on('error', fail);
    checksProc.once('close', code => {
      if (!existsSync(started)) { watcher.close(); fail(new Error(`gh pr checks exited ${code} before workflow started`)); }
    });
  });

  const commentStart = Date.now();
  execFileSync(gh, ['pr', 'comment', '1', '--body', 'concurrent comment'], { cwd, encoding: 'utf8', timeout: 5000 });
  const commentMs = Date.now() - commentStart;
  assert.ok(commentMs < 1500, `pr comment blocked on workflow execution (${commentMs}ms)`);

  const [status] = await once(checksProc, 'close');
  assert.equal(status, 0);
  const comments = JSON.parse(execFileSync(gh, ['pr', 'view', '1', '--json', 'comments'], { cwd, encoding: 'utf8', timeout: 10000 })).comments;
  assert.ok(comments.some(item => item.body === 'concurrent comment'), 'concurrent comment was lost');

  const shortLived = spawn(process.execPath, ['-e', 'process.exit(0)']);
  const deadPid = shortLived.pid;
  await once(shortLived, 'close');
  const lockDir = join(cwd, '.git/gh-state.lock');
  mkdirSync(lockDir);
  writeFileSync(join(lockDir, 'pid'), String(deadPid));
  const reclaimStart = Date.now();
  const view = JSON.parse(execFileSync(gh, ['pr', 'view', '1', '--json', 'comments'], { cwd, encoding: 'utf8', timeout: 5000 }));
  assert.ok(Date.now() - reclaimStart < 3000, 'dead lock was not reclaimed promptly');
  assert.ok(view.comments.some(item => item.body === 'concurrent comment'));
});

test('importing eval case modules performs no fixture I/O', { timeout: 20000 }, t => {
  const dir = workspace(t);
  const preload = join(dir, 'guard.mjs');
  writeFileSync(preload, `
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
globalThis.__io = [];
for (const name of ['readFileSync', 'readdirSync', 'globSync']) {
  const orig = fs[name];
  fs[name] = (...args) => {
    const caller = (new Error().stack ?? '').split('\\n')[2] ?? '';
    if (name !== 'readFileSync' || !caller.includes('node:internal/modules/')) {
      globalThis.__io.push(\`\${name}(\${String(args[0])})\`);
    }
    return orig(...args);
  };
}
syncBuiltinESMExports();
`);
  const modules = [
    'evals/github/gh.mjs',
    ...listCases().flatMap(id => ['check.mjs', 'samples.mjs', 'setup.mjs', 'versions.mjs']
      .flatMap(file => {
        const path = join('evals/cases', id, file);
        return existsSync(path) ? [path] : [];
      })),
  ];
  const runner = `
    import { pathToFileURL } from 'node:url';
    import { resolve } from 'node:path';
    for (const file of ${JSON.stringify(modules)}) {
      await import(pathToFileURL(resolve(file)).href);
    }
    if (globalThis.__io.length) {
      console.error(globalThis.__io.join('\\n'));
      process.exit(1);
    }
  `;
  chmodSync(preload, 0o644);
  execFileSync(process.execPath, ['--import', preload, '--input-type=module', '-e', runner], { timeout: 20000 });
});
