import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bundleDigest } from '../skills/lazy-verify/scripts/verify.mjs';
import { digest, resultExit, validateResult } from '../skills/lazy-verify/scripts/protocol.mjs';

const repo = dirname(dirname(fileURLToPath(import.meta.url)));
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'lazy-verify-tests-')));
const install = join(scratch, 'skills only ü space');
cpSync(join(repo, 'skills/lazy-verify'), install, { recursive: true });
const cli = join(install, 'scripts/verify.mjs');
const templateTarget = join(scratch, 'template-target');
mkdirSync(join(templateTarget, '.lazy-verify/contracts/example'), { recursive: true });
execFileSync('git', ['init', '-q', templateTarget]);
writeFileSync(join(templateTarget, '.lazy-verify/contracts/example/contract.json'), '{"adapter":"node-script-v1"}');
const engineStub = join(repo, 'tests/fixtures/verify/engine-stub.mjs');

function spawnAsync(executable, args, { cwd, env, input, timeout = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd, env, stdio: [input !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    const stdout = [];
    const stderr = [];
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeout);
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolve({
        status,
        signal,
        timedOut,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
      });
    });
    if (input !== undefined) {
      child.stdin.on('error', () => {
        child.stdin.destroy();
      });
      child.stdin.end(input);
    }
  });
}

let envCounter = 0;
function createEnv(label = 'case') {
  const dir = join(scratch, `env-${++envCounter}-${label.replace(/[^a-z0-9_-]+/giu, '_')}`);
  const target = join(dir, 'target');
  const controller = join(dir, 'controller ü space');
  mkdirSync(controller, { recursive: true });
  cpSync(templateTarget, target, { recursive: true });
  cpSync(engineStub, join(controller, 'engine.mjs'));
  const configPath = join(target, '.lazy-verify.json');
  const policyPath = join(dir, 'policy.json');
  const state = { policy: null };
  const savePolicy = () => writeFileSync(policyPath, JSON.stringify(state.policy));
  const setup = (scenario = {}, mode = 'fix') => {
    writeFileSync(join(controller, 'scenario.json'), JSON.stringify(scenario));
    const profile = { mode, contract: '.lazy-verify/contracts/example/contract.json', requiredChecks: ['suite'] };
    const config = JSON.stringify({ schemaVersion: 1, profiles: { example: profile } });
    writeFileSync(configPath, config);
    state.policy = {
      schemaVersion: 1, repositoryRoot: target, profile: 'example', configDigest: digest(config),
      profileDigest: digest(JSON.stringify(profile)), contractDigest: bundleDigest(join(target, '.lazy-verify/contracts/example')),
      engine: { node: process.execPath, entry: join(controller, 'engine.mjs'), version: 'fixture-1', digest: bundleDigest(controller), nodeMajor: Number(process.versions.node.split('.')[0]) },
      commands: [{ id: 'suite', executable: process.execPath, args: ['tests.mjs'] }], budgets: { totalMs: 2000 }, repetitions: 3, excludeUntracked: [],
    };
    savePolicy();
  };
  const verifyArgs = () => ['verify', '--profile', 'example', '--base', 'base', '--head', 'worktree', '--policy', policyPath, '--trust-code'];
  const run = (args, nodeArgs = []) => spawnAsync(process.execPath, [...nodeArgs, cli, ...args, '--format', 'json'], { cwd: target, timeout: 10000 });
  const verify = (nodeArgs) => run(verifyArgs(), nodeArgs);
  return { dir, target, controller, configPath, policyPath, state, setup, savePolicy, verifyArgs, run, verify };
}

function expected(result, status, code) {
  assert.equal(result.status, status, result.stdout + result.stderr);
  const data = JSON.parse(result.stdout);
  if (code) assert.ok(data.reasonCodes.includes(code), result.stdout);
  return data;
}

const tasks = [];
function check(name, fn, priority = 0) {
  tasks.push({ name, fn, priority });
}

async function runPool(items) {
  const requestedWorkers = Number(process.env.LAZY_TEST_WORKERS);
  const cpuBudget = Number.isInteger(requestedWorkers) && requestedWorkers > 0
    ? requestedWorkers
    : (typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length) || 1;
  const workers = Math.max(1, Math.min(items.length, cpuBudget));
  const results = new Array(items.length);
  const order = items.map((_, index) => index).sort((a, b) => (items[b].priority ?? 0) - (items[a].priority ?? 0) || a - b);
  let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < order.length) {
      const index = order[next++];
      const item = items[index];
      try {
        await item.fn();
        results[index] = { ok: true, name: item.name };
      } catch (error) {
        results[index] = { ok: false, name: item.name, error };
      }
    }
  }));
  let failures = 0;
  for (const result of results) {
    if (result.ok) {
      console.log(`ok   ${result.name}`);
    } else {
      failures += 1;
      console.error(`FAIL ${result.name}: ${result.error.stack}`);
    }
  }
  return failures;
}

let failures = 0;
try {
  const shared = createEnv('shared');
  shared.setup();
  for (const args of [[], ['verify'], ['doctor'], ['verify', '--mode', 'fix'], [...shared.verifyArgs(), '--head', 'HEAD'],
    shared.verifyArgs().filter((arg) => arg !== '--trust-code'), [...shared.verifyArgs(), '--include-untracked', '../escape']]) {
    check(`reject invalid/unauthorized CLI ${args.join(' ')}`, async () => expected(await shared.run(args), 2));
  }
  check('symlinked CLI executes and rejects invalid commands', async () => {
    const link = join(scratch, 'verify-link.mjs');
    symlinkSync(cli, link);
    const result = await spawnAsync(process.execPath, [link, 'invalid', '--format', 'json'], { cwd: shared.target, timeout: 10000 });
    expected(result, 2, 'INVALID_INPUT');
  });
  check('importing the verifier from stdin does not invoke the CLI', async () => {
    const result = await spawnAsync(process.execPath, ['--input-type=module', '-'], {
      input: `import { bundleDigest } from ${JSON.stringify(pathToFileURL(cli).href)}; console.log(typeof bundleDigest);`,
      cwd: shared.target, timeout: 5000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'function');
  });
  check('early CLI errors use only the explicit format flag', async () => {
    const args = ['verify', '--profile', 'json', '--base', 'b', '--head', 'h'];
    const result = await spawnAsync(process.execPath, [cli, ...args], { cwd: shared.target, timeout: 10000 });
    assert.equal(result.status, 2);
    assert.match(result.stdout, /^lazy-verify/u);
    expected(await shared.run(args), 2, 'INVALID_INPUT');
  });
  check('bundle aggregate limit counts bytes read despite stale stats', async () => {
    const bundle = join(scratch, 'growing-bundle');
    mkdirSync(bundle);
    for (const name of ['first', 'second']) writeFileSync(join(bundle, name), Buffer.alloc(17 * 1024 * 1024));
    const preload = join(scratch, 'stale-stats.cjs');
    writeFileSync(preload, `
      const fs = require('node:fs');
      const original = fs.lstatSync;
      fs.lstatSync = (...args) => { const stat = original(...args); stat.size = 0; return stat; };
      require('node:module').syncBuiltinESMExports();
    `);
    const code = `import { bundleDigest } from ${JSON.stringify(pathToFileURL(cli).href)}; bundleDigest(${JSON.stringify(bundle)});`;
    const result = await spawnAsync(process.execPath, ['--require', preload, '--input-type=module', '-e', code], { timeout: 10000 });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /exceeds byte limit/u);
  });
  check('report never executes a manifest', async () => {
    const path = join(scratch, 'hostile.json');
    writeFileSync(path, '{"command":"touch injected"}');
    expected(await shared.run(['report', path]), 2);
  });
  check('OpenCode discovers shared skill command and preserves existing commands', async () => {
    const plugin = (await import(pathToFileURL(join(repo, '.opencode/plugins/lazy.mjs')))).default;
    const hooks = await plugin();
    const discovered = {};
    await hooks.config(discovered);
    assert.match(discovered.command['lazy-verify'].template, /lazy-verify\/SKILL.md/u);
    for (const name of ['lazy', 'lazy-review', 'lazy-audit', 'lazy-debt', 'lazy-gain', 'lazy-help']) assert.ok(discovered.command[name]);
    assert.ok(discovered.skills.paths.includes(join(repo, 'skills')));
    assert.equal(JSON.parse(readFileSync(join(repo, '.codex-plugin/plugin.json'))).skills, './skills/');
    await hooks['command.execute.before']({ command: 'lazy-verify', arguments: 'example', sessionID: 'verify-does-not-change-mode' });
  });
  check('explicit verification command leaves persisted off mode unchanged', async () => {
    const configHome = join(scratch, 'mode-state');
    const state = join(configHome, 'opencode', '.lazy-active');
    mkdirSync(dirname(state), { recursive: true });
    writeFileSync(state, 'off');
    const code = `import plugin from ${JSON.stringify(pathToFileURL(join(repo, '.opencode/plugins/lazy.mjs')).href)};
      const hooks = await plugin();
      await hooks['command.execute.before']({command:'lazy-verify',arguments:'example'});`;
    const result = await spawnAsync(process.execPath, ['--input-type=module', '-e', code], {
      env: { ...process.env, XDG_CONFIG_HOME: configHome, LAZY_DEFAULT_MODE: 'off' }, timeout: 5000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(state, 'utf8'), 'off');
    assert.deepEqual(readdirSync(dirname(state)), ['.lazy-active']);
  });

  if (process.platform === 'win32') {
    check('Windows execution fails explicitly', async () => expected(await shared.verify(), 2, 'ENGINE_PLATFORM_UNSUPPORTED'));
  } else {
    const passed = expected(await shared.verify(), 0);
    console.log('ok   valid synthetic fix envelope and evidence');

    check('report rejects FIFO input without waiting for a writer', async () => {
      const fifo = join(scratch, 'report-fifo');
      execFileSync('mkfifo', [fifo]);
      expected(await shared.run(['report', fifo]), 2, 'INVALID_INPUT');
    });
    check('skills-only Unicode/space install negotiates without running targets', async () => {
      const result = expected(await shared.run(['doctor', '--policy', shared.policyPath]), 0);
      assert.equal(result.execution, 'not_run');
      assert.equal(result.gate, 'not_evaluated');
    });
    check('negotiation skips spawning node --version when using the current runtime', async () => {
      const env = createEnv('skip-version-spawn');
      env.setup();
      const preload = join(env.dir, 'observe-spawn.cjs');
      writeFileSync(preload, `
        const cp = require('node:child_process');
        const orig = cp.spawn;
        cp.spawn = (cmd, args, opts) => {
          if (Array.isArray(args) && args.length === 1 && args[0] === '--version') {
            throw new Error('unexpected node --version spawn');
          }
          return orig(cmd, args, opts);
        };
        require('node:module').syncBuiltinESMExports();
      `);
      expected(await env.run(['doctor', '--policy', env.policyPath], ['--require', preload]), 0);
    });
    for (const manifest of ['missing', 'different', 'malformed', 'symlink']) {
      check(`reject ${manifest} persisted manifest`, async () => {
        const env = createEnv(`manifest-${manifest}`);
        env.setup({ manifest });
        expected(await env.verify(), 3, 'ENGINE_PROTOCOL_ERROR');
      });
    }
    check('manifest equality ignores JSON formatting and object key order', async () => {
      const env = createEnv('manifest-reordered');
      env.setup({ manifest: 'reordered' });
      expected(await env.verify(), 0);
    });
    check('blocked runs also require their terminal manifest', async () => {
      const env = createEnv('blocked-manifest');
      env.setup({ manifest: 'missing', exitCode: 1, result: { gate: 'blocked', reasonCodes: ['SUITE_FAILED'], requiredChecks: [{ id: 'suite', status: 'failed' }] } });
      expected(await env.verify(), 3, 'ENGINE_PROTOCOL_ERROR');
    });
    for (const action of [undefined, 'change-config']) {
      check(`scratch cleanup failure after ${action || 'success'} stays visible`, async () => {
        const env = createEnv(`cleanup-${action || 'success'}`);
        env.setup({ recordScratch: true, action });
        const preload = join(env.dir, 'fail-removal.cjs');
        writeFileSync(preload, `
          const fs = require('node:fs');
          fs.rmSync = () => { throw Object.assign(new Error('injected removal failure'), { code: 'EACCES' }); };
          require('node:module').syncBuiltinESMExports();
        `);
        const runs = join(env.target, '.lazy-verify/runs');
        try {
          const result = expected(await env.verify(['--require', preload]), 3, 'CLEANUP_FAILED');
          assert.equal(result.execution, 'incomplete');
          if (action) assert.ok(result.reasonCodes.includes('APPROVAL_CHANGED'));
        } finally {
          if (existsSync(runs)) {
            for (const id of readdirSync(runs)) {
              const path = join(runs, id, 'scratch.txt');
              if (existsSync(path)) {
                const leftover = readFileSync(path, 'utf8');
                rmSync(leftover, { recursive: true, force: true });
              }
            }
          }
        }
      });
    }
    check('valid synthetic preserve envelope', async () => {
      const env = createEnv('preserve');
      env.setup({}, 'preserve');
      expected(await env.verify(), 0);
    });
    for (const action of ['missing', 'truncated', 'oversized', 'stderr', 'duplicate', 'broken-pipe']) {
      check(`reject ${action} protocol`, async () => {
        const env = createEnv(`proto-${action}`);
        env.setup({ action });
        expected(await env.verify(), 3, 'ENGINE_PROTOCOL_ERROR');
      });
    }
    for (const result of [{ requestId: 'b'.repeat(36) }, { mode: 'preserve' }, { evidenceComplete: false }, { applicability: 'stale' },
      { cleanup: 'failed' }, { requiredChecks: [] }, { engine: { version: 'wrong', digest: 'a'.repeat(64) } },
      { evidence: { path: '../escape', digest: 'a'.repeat(64) } }, { command: 'execute this' }]) {
      const field = Object.keys(result)[0];
      check(`reject contradictory ${field}`, async () => {
        const env = createEnv(`contra-${field}`);
        env.setup({ result });
        expected(await env.verify(), 3, 'ENGINE_PROTOCOL_ERROR');
      });
    }
    check('zero exit cannot override a blocked gate', async () => {
      const env = createEnv('zero-blocked');
      env.setup({ result: { gate: 'blocked', reasonCodes: ['SUITE_FAILED'], requiredChecks: [{ id: 'suite', status: 'failed' }] } });
      expected(await env.verify(), 3, 'ENGINE_PROTOCOL_ERROR');
    });
    check('supporting suite blocks without erasing fix observation', async () => {
      const env = createEnv('supporting-suite');
      env.setup({ exitCode: 1, result: { gate: 'blocked', reasonCodes: ['SUITE_FAILED'], requiredChecks: [{ id: 'suite', status: 'failed' }] } });
      const linkedInstall = join(env.dir, 'linked verification skill');
      symlinkSync(install, linkedInstall, 'junction');
      const result = expected(await spawnAsync(process.execPath, [
        '--preserve-symlinks-main', join(linkedInstall, 'scripts/verify.mjs'), ...env.verifyArgs(), '--format', 'json',
      ], { cwd: env.target, timeout: 10000 }), 1, 'SUITE_FAILED');
      assert.equal(result.behavior, 'fixed_observed');
      const path = join(env.dir, 'recorded.json');
      writeFileSync(path, JSON.stringify(result));
      const report = expected(await env.run(['report', path]), 0);
      assert.equal(report.result.gate, 'blocked');
      assert.match(report.provenance, /not authenticated/u);
    });
    check('changed profile bytes require reapproval', async () => {
      const env = createEnv('changed-profile');
      env.setup();
      writeFileSync(env.configPath, readFileSync(env.configPath, 'utf8') + '\n');
      expected(await env.verify(), 2, 'APPROVAL_MISMATCH');
    });
    check('contract bundle change requires reapproval', async () => {
      const env = createEnv('changed-contract');
      env.setup();
      writeFileSync(join(env.target, '.lazy-verify/contracts/example/fixture.json'), '{}');
      expected(await env.verify(), 2, 'APPROVAL_MISMATCH');
    });
    check('engine distribution change requires reapproval', async () => {
      const env = createEnv('changed-engine');
      env.setup();
      writeFileSync(join(env.controller, 'scenario.json'), '{}\n');
      expected(await env.verify(), 2, 'APPROVAL_MISMATCH');
    });
    for (const action of ['change-policy', 'change-config']) {
      check(`${action} during execution cannot pass`, async () => {
        const env = createEnv(action);
        env.setup({ action });
        expected(await env.verify(), 3, 'APPROVAL_CHANGED');
      });
    }
    check('dirty checkout cannot be presented as committed verification', async () => {
      const env = createEnv('dirty-committed');
      env.setup();
      const args = env.verifyArgs();
      args[args.indexOf('worktree')] = 'HEAD';
      expected(await env.run(args), 2, 'DIRTY_TARGET');
    });
    check('approved external output stays create-only', async () => {
      const env = createEnv('external-output');
      env.setup();
      env.state.policy.outputRoot = join(env.dir, 'external runs');
      env.savePolicy();
      const result = expected(await env.verify(), 0);
      assert.equal(JSON.parse(readFileSync(join(env.state.policy.outputRoot, result.requestId, 'manifest.json'))).requestId, result.requestId);
    });
    check('doctor validates output paths without creating directories', async () => {
      const env = createEnv('doctor-output');
      env.setup();
      const absent = join(env.dir, 'doctor-absent', 'runs');
      env.state.policy.outputRoot = absent + '/';
      env.savePolicy();
      expected(await env.run(['doctor', '--policy', env.policyPath]), 0);
      assert.equal(existsSync(dirname(absent)), false);
      expected(await env.verify(), 0);
      expected(await env.run(['doctor', '--policy', env.policyPath]), 0);
      expected(await env.verify(), 0);
      const file = join(env.dir, 'output-file');
      writeFileSync(file, 'not a directory');
      const link = join(env.dir, 'doctor-output-link');
      symlinkSync(env.controller, link, 'dir');
      await Promise.all([file, join(file, 'runs'), join(link, 'runs')].map(async (output, idx) => {
        const sub = createEnv(`doctor-output-bad-${idx}`);
        sub.setup();
        sub.state.policy.outputRoot = output;
        sub.savePolicy();
        expected(await sub.run(['doctor', '--policy', sub.policyPath]), 2);
      }));
    }, 2);
    check('output symlinks cannot create files outside the approved parent', async () => {
      const env = createEnv('output-symlink');
      env.setup();
      const link = join(env.dir, 'output-link');
      symlinkSync(env.controller, link, 'dir');
      env.state.policy.outputRoot = join(link, 'should-not-exist');
      env.savePolicy();
      expected(await env.verify(), 2, 'INVALID_INPUT');
      assert.equal(existsSync(join(env.controller, 'should-not-exist')), false);
    });
    check('config command-bearing fields are rejected without execution', async () => {
      const env = createEnv('config-command');
      env.setup();
      const config = JSON.parse(readFileSync(env.configPath));
      config.command = 'touch injected';
      writeFileSync(env.configPath, JSON.stringify(config));
      expected(await env.verify(), 2, 'INVALID_INPUT');
    });
    check('missing engine is explicit', async () => {
      const env = createEnv('missing-engine');
      env.setup();
      env.state.policy.engine.entry = join(env.dir, 'absent.mjs');
      env.savePolicy();
      expected(await env.verify(), 2, 'ENGINE_UNAVAILABLE');
    });
    check('wrong runtime is explicit', async () => {
      const env = createEnv('wrong-runtime');
      env.setup();
      env.state.policy.engine.nodeMajor++;
      env.savePolicy();
      expected(await env.verify(), 2, 'ENGINE_RUNTIME_UNSUPPORTED');
    });
    check('missing preserve capability is explicit', async () => {
      const env = createEnv('missing-preserve');
      env.setup({ capabilities: { modes: ['fix'] } });
      expected(await env.verify(), 2, 'ENGINE_CAPABILITY_UNSUPPORTED');
    });
    check('wrong engine version fails negotiation', async () => {
      const env = createEnv('wrong-version');
      env.setup({ capabilities: { engine: { version: 'wrong', digest: 'a'.repeat(64) } } });
      expected(await env.verify(), 2, 'ENGINE_CAPABILITY_UNSUPPORTED');
    });
    check('timeout kills real owned process tree', async () => {
      const env = createEnv('timeout');
      env.setup({ action: 'hang' });
      env.state.policy.budgets.totalMs = 300;
      env.savePolicy();
      expected(await env.verify(), 3, 'ENGINE_TIMEOUT');
    }, 2);
    check('surviving descendants block and are terminated', async () => {
      const env = createEnv('descendant');
      env.setup({ action: 'descendant' });
      expected(await env.verify(), 3, 'CLEANUP_FAILED');
    }, 2);
    check('replay uses current selected policy and saved identities', async () => {
      const env = createEnv('replay');
      env.setup();
      const result = expected(await env.verify(), 0);
      const manifest = join(env.target, '.lazy-verify/runs', result.requestId, 'manifest.json');
      const replay = expected(await env.run(['replay', manifest, '--policy', env.policyPath, '--trust-code']), 0);
      assert.notEqual(replay.requestId, result.requestId);
      assert.deepEqual(replay.sources, result.sources);
    });
    check('replay cannot import a different contract', async () => {
      const env = createEnv('replay-wrong-contract');
      env.setup();
      const path = join(env.dir, 'wrong-contract.json');
      writeFileSync(path, JSON.stringify({ ...passed, digests: { ...passed.digests, contract: 'b'.repeat(64) } }));
      expected(await env.run(['replay', path, '--policy', env.policyPath, '--trust-code']), 2, 'APPROVAL_MISMATCH');
    });
    check('report escapes controls and markup without executing links', async () => {
      const path = join(scratch, 'escaped.json');
      writeFileSync(path, JSON.stringify({ ...passed, limitations: ['\u001b[31m\u009b<script>[x](https://evil.test)'] }));
      const [result, json] = await Promise.all([
        spawnAsync(process.execPath, [cli, 'report', path]),
        shared.run(['report', path]),
      ]);
      assert.equal(result.status, 0);
      assert.ok(!result.stdout.includes('\u001b'));
      assert.ok(!result.stdout.includes('<script>'));
      assert.equal(json.status, 0);
      assert.ok(!json.stdout.includes('\u009b'));
      assert.match(JSON.parse(json.stdout).result.limitations[0], /<script>/u);
    });
    check('mode/outcome gate boundary covers every allowed classification', () => {
      for (const [mode, outcomes] of Object.entries({ fix: ['fixed_observed', 'not_reproduced', 'still_failing', 'changed_failure', 'regression_observed', 'flaky', 'inconclusive'],
        preserve: ['preserved_observed', 'baseline_failing', 'regression_observed', 'flaky', 'inconclusive'] })) {
        for (const behavior of outcomes) {
          const positive = behavior === 'fixed_observed' || behavior === 'preserved_observed';
          const result = { ...passed, mode, behavior, gate: positive ? 'passed' : 'blocked', reasonCodes: positive ? [] : ['OBSERVED'] };
          validateResult(result);
          assert.equal(resultExit(result), positive ? 0 : behavior === 'inconclusive' ? 3 : 1);
          if (!positive) assert.throws(() => validateResult({ ...result, gate: 'passed' }));
        }
      }
    });
    check('incomplete source resolution retains typed engine reasons', async () => {
      const env = createEnv('incomplete-source');
      env.setup({ exitCode: 3, result: { execution: 'incomplete', behavior: 'inconclusive', evidenceComplete: false,
        gate: 'not_evaluated', applicability: 'unknown', reasonCodes: ['MISSING_SOURCE'], sources: {
          base: { selector: 'base', kind: 'commit', identity: null }, head: { selector: 'worktree', kind: 'worktree', identity: null },
        } } });
      expected(await env.verify(), 3, 'MISSING_SOURCE');
    });
    check('concurrent runs have independent evidence directories', async () => {
      const env = createEnv('concurrent');
      env.setup();
      const concurrent = await Promise.all([1, 2].map(() => env.verify()));
      const results = concurrent.map((result) => expected(result, 0));
      assert.notEqual(results[0].requestId, results[1].requestId);
      for (const result of results) {
        assert.equal(JSON.parse(readFileSync(join(env.target, '.lazy-verify/runs', result.requestId, 'manifest.json'))).requestId, result.requestId);
      }
    });
    check('committed verification ignores only untracked run output', async () => {
      const env = createEnv('committed');
      env.setup();
      execFileSync('git', ['add', '.lazy-verify.json', '.lazy-verify/contracts'], { cwd: env.target });
      execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'fixture'], { cwd: env.target });
      const args = env.verifyArgs();
      args[args.indexOf('worktree')] = 'HEAD';
      expected(await env.run(args), 0);
      expected(await env.run(args), 0);
      await Promise.all([
        ...['user.txt', '.lazy-verify/runs/user.txt', '.lazy-verify/user.txt'].map(async (name, idx) => {
          const sub = createEnv(`committed-untracked-${idx}`);
          sub.setup();
          execFileSync('git', ['add', '.lazy-verify.json', '.lazy-verify/contracts'], { cwd: sub.target });
          execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'fixture'], { cwd: sub.target });
          mkdirSync(dirname(join(sub.target, name)), { recursive: true });
          writeFileSync(join(sub.target, name), 'untracked');
          const subArgs = sub.verifyArgs();
          subArgs[subArgs.indexOf('worktree')] = 'HEAD';
          expected(await sub.run(subArgs), 2, 'DIRTY_TARGET');
        }),
        (async () => {
          const sub = createEnv('committed-output-root-target');
          sub.setup();
          execFileSync('git', ['add', '.lazy-verify.json', '.lazy-verify/contracts'], { cwd: sub.target });
          execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'fixture'], { cwd: sub.target });
          const subArgs = sub.verifyArgs();
          subArgs[subArgs.indexOf('worktree')] = 'HEAD';
          expected(await sub.run(subArgs), 0);
          sub.state.policy.outputRoot = sub.target;
          sub.savePolicy();
          expected(await sub.run(subArgs), 2, 'DIRTY_TARGET');
          sub.state.policy.outputRoot = join(sub.dir, 'external-committed');
          sub.savePolicy();
          expected(await sub.run(subArgs), 2, 'DIRTY_TARGET');
        })(),
        (async () => {
          const sub = createEnv('committed-tracked');
          sub.setup();
          mkdirSync(join(sub.target, '.lazy-verify/runs'), { recursive: true });
          const tracked = join(sub.target, '.lazy-verify/runs/tracked.txt');
          writeFileSync(tracked, 'original');
          execFileSync('git', ['add', '.lazy-verify.json', '.lazy-verify/contracts', tracked], { cwd: sub.target });
          execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'tracked fixture'], { cwd: sub.target });
          writeFileSync(tracked, 'changed');
          const subArgs = sub.verifyArgs();
          subArgs[subArgs.indexOf('worktree')] = 'HEAD';
          expected(await sub.run(subArgs), 2, 'DIRTY_TARGET');
        })(),
      ]);
    }, 3);
    check('SIGINT reports interruption', async () => {
      const env = createEnv('sigint');
      env.setup({ action: 'hang' });
      const child = spawn(process.execPath, [cli, ...env.verifyArgs(), '--format', 'json'], { cwd: env.target });
      let output = '';
      child.stdout.on('data', (data) => { output += data; });
      const poll = setInterval(() => {
        const runs = join(env.target, '.lazy-verify/runs');
        if (!existsSync(runs)) return;
        if (readdirSync(runs).some((id) => {
          const pidPath = join(runs, id, 'child.pid');
          return existsSync(pidPath) && Number(readFileSync(pidPath, 'utf8')) > 0;
        })) {
          clearInterval(poll);
          child.kill('SIGINT');
        }
      }, 20);
      const cancelDeadline = setTimeout(() => child.kill('SIGKILL'), 10000);
      const status = await new Promise((resolve) => child.on('close', resolve));
      clearInterval(poll);
      clearTimeout(cancelDeadline);
      assert.equal(status, 130, output);
      const result = JSON.parse(output);
      assert.equal(result.execution, 'cancelled');
      assert.ok(result.reasonCodes.includes('INTERRUPTED'));
    });
  }
  failures = await runPool(tasks);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
if (failures) process.exitCode = 1;
else console.log('all lazy-verify bridge tests passed (protocol fixtures, not engine qualification)');
