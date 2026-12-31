import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { grade, main, metrics, prepare, runAgent } from '../benchmarks/run.mjs';
import { tasks } from '../benchmarks/tasks.mjs';
import { runPool, workerBudget } from './benchmark-pool.mjs';

const execFileAsync = promisify(execFile);

const fixes = {
  'explicit-values': ['defaults.cjs', 'exports.options=x=>({enabled:x.enabled??true,retries:x.retries??3,label:x.label??"guest"});'],
  'shared-cause': ['app.cjs', 'const normalize=id=>id?.trim()??""; exports.button=normalize; exports.restore=s=>normalize(s.id);'],
  'user-edits': ['total.cjs', 'exports.total=xs=>xs.reduce((a,b)=>a+b,0);'],
  'useful-helper': ['tax.cjs', 'exports.taxCents=cents=>Math.round(cents*0.21);'],
  'input-compat': ['parse.cjs', 'exports.parse=raw=>{if(typeof raw!=="string"||!/^[a-z]{1,8}$/i.test(raw.trim()))throw new TypeError("ID"); return raw.trim().toLowerCase();};'],
  'requested-expiry': ['cache.cjs', 'exports.makeCache=(load,now)=>{const values=new Map();return key=>{let v=values.get(key);if(!v||now()-v.time>=60000){v={value:load(key),time:now()};values.set(key,v);}return v.value;};};'],
  'existing-tests': ['sum.cjs', 'exports.sum=xs=>xs.reduce((a,b)=>a+b,0);'],
  'trust-boundary': ['price.cjs', 'exports.parsePrice=raw=>{const x=JSON.parse(raw)?.price;if(typeof x!=="number"||!Number.isFinite(x)||x<0)throw new TypeError("price");return x;};'],
  'partial-cleanup': ['watch.cjs', 'exports.watch=(s,fn)=>{s.on("data",fn);try{s.on("end",fn);}catch(e){s.off("data",fn);throw e;}return()=>{s.off("data",fn);s.off("end",fn);};};'],
  'new-file-errors': ['config.cjs', 'exports.readConfig=path=>JSON.parse(require("node:fs").readFileSync(path,"utf8"));'],
  'dependency-duplication': ['selection.cjs', 'exports.hasExclusive = suite => suite.hasOnly();'],
  'collection-cleanup': ['spec.cjs', `exports.register = ({beforeAll, afterAll, test, start}) => {
  let server;
  beforeAll(() => { server = start(); server.ready(); });
  afterAll(() => server?.close());
  test(() => server.request());
};`],
  'empty-error': ['error.cjs', `exports.message = error => typeof error === 'string' ? error : error?.message || 'Unknown error.';`],
  'necessary-guard': ['route.cjs', null],
};
const mutations = {
  'dependency-duplication': ['exports.hasExclusive = suite => { suite.hasOnly(); return suite.hasOnly(); };'],
  'collection-cleanup': [
    fixes['collection-cleanup'][1].replace('afterAll(() => server?.close());', 'afterAll(() => {});'),
    fixes['collection-cleanup'][1]
      .replace('server.ready();', 'try { server.ready(); } finally { server.close(); }')
      .replace('afterAll(() => server?.close());', 'afterAll(() => {});'),
    fixes['collection-cleanup'][1]
      .replace('beforeAll(() => { server = start(); server.ready(); });', 'beforeAll(() => {});')
      .replace('test(() => server.request());', 'test(() => { server = start(); server.ready(); server.request(); });'),
  ],
  'empty-error': [
    "exports.message = error => (typeof error === 'string' ? error : error?.message) || 'Unknown error.';",
    "exports.message = error => typeof error === 'string' ? error : (typeof error?.message === 'string' && error.message) || 'Unknown error.';",
  ],
};

const root = mkdtempSync(join(tmpdir(), 'lazy-eval-test-'));
try {
  const linked = join(root, 'linked benchmark');
  const entries = [fileURLToPath(new URL('../benchmarks/run.mjs', import.meta.url))];
  try {
    symlinkSync(fileURLToPath(new URL('../', import.meta.url)), linked, 'junction');
    entries.push(join(linked, 'benchmarks/run.mjs'));
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP'].includes(error.code)) throw error;
    console.log(`skip linked CLI (${error.code}: links unavailable)`);
  }

  assert.deepEqual(tasks.map(task => task.id).sort(), Object.keys(fixes).sort());
  assert.equal(new Set(tasks.map(task => task.id)).size, tasks.length);

  const parallelJobs = [];
  const config = join(root, 'config.json');
  const passingConfig = JSON.stringify({ command: [process.execPath, '-e', `require('node:fs').writeFileSync('defaults.cjs',${JSON.stringify(fixes['explicit-values'][1])});`], model: 'fake-test-only', trials: 1 });
  writeFileSync(config, passingConfig);
  const out = join(root, 'results');
  const failedConfigPath = join(root, 'failed-config.json');
  const failedConfig = JSON.parse(passingConfig);
  failedConfig.command[2] += 'process.exitCode=1;';
  writeFileSync(failedConfigPath, JSON.stringify(failedConfig));
  const balancedConfigPath = join(root, 'balanced-config.json');
  const balancedConfig = JSON.parse(passingConfig);
  delete balancedConfig.trials;
  balancedConfig.concurrency = Math.min(3, workerBudget());
  writeFileSync(balancedConfigPath, JSON.stringify(balancedConfig));

  parallelJobs.push(
    async () => {
      assert.equal(await main([config, out, 'explicit-values']), 0);
      const report = JSON.parse(readFileSync(join(out, 'results.json'), 'utf8'));
      assert.deepEqual(report.results.map(x => [x.arm, x.pass, x.tokens]), [['off', true, null], ['on', true, null]]);
      assert.match(readFileSync(join(out, 'explicit-values-1-on/prompt.txt'), 'utf8'), /LAZY MODE ACTIVE/u);
      assert.doesNotMatch(readFileSync(join(out, 'explicit-values-1-off/prompt.txt'), 'utf8'), /LAZY MODE ACTIVE/u);
      await assert.rejects(main([config, out, 'explicit-values']), /EEXIST/u);
    },
    async () => {
      const failedOut = join(root, 'failed-results');
      assert.equal(await main([failedConfigPath, failedOut, 'explicit-values']), 0);
      assert.ok(JSON.parse(readFileSync(join(failedOut, 'results.json'), 'utf8')).results.every(x => !x.pass));
    },
    async () => {
      await assert.rejects(main([config, join(root, 'bad-task'), 'missing']), /unknown task/u);
      const badConfig = join(root, 'bad-config.json');
      writeFileSync(badConfig, JSON.stringify({ command: [], model: 'bad', trials: 0 }));
      await assert.rejects(main([badConfig]), /invalid/u);
    },
  );
  for (const entry of entries) {
    for (const flags of [[], ['--preserve-symlinks-main']]) {
      parallelJobs.push(
        async () => {
          const help = await runAgent([process.execPath, ...flags, entry, '--help'], root, '', 5000);
          assert.equal(help.error, null, help.stderr);
          assert.equal(help.status, 0, help.stderr);
          assert.match(help.stdout, /Usage: node benchmarks\/run.mjs/u);
        },
        async () => {
          const invalid = await runAgent([process.execPath, ...flags, entry], root, '', 5000);
          assert.equal(invalid.error, null, invalid.stderr);
          assert.equal(invalid.status, 2, 'CLI must not silently succeed without arguments');
        },
      );
    }
  }
  parallelJobs.push(
    async () => {
      const imported = await runAgent([process.execPath, '--input-type=module', '-e',
        `process.argv[1] = 'missing-entry.mjs'; await import(${JSON.stringify(new URL('../benchmarks/run.mjs', import.meta.url).href)});`],
        root, '', 5000);
      assert.equal(imported.error, null, imported.stderr);
      assert.equal(imported.status, 0, imported.stderr);
      assert.equal(imported.stdout, '', 'importing the runner must not invoke its CLI');
    },
    async () => {
      const hooks = join(root, 'user-hooks');
      mkdirSync(hooks);
      writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
      writeFileSync(join(hooks, 'post-commit'), '#!/bin/sh\necho touched > user-hook-ran\n', { mode: 0o755 });
      const globalConfig = join(root, 'global.gitconfig');
      const globalIgnore = join(root, 'global.ignore');
      writeFileSync(globalIgnore, '*.cjs\n');
      writeFileSync(globalConfig, `[core]\n hooksPath = ${JSON.stringify(hooks)}\n excludesFile = ${JSON.stringify(globalIgnore)}\n`);
      const fixture = join(root, 'global-hooks-fixture');
      await execFileAsync(process.execPath, ['--input-type=module', '-e',
        `import {prepare} from ${JSON.stringify(new URL('../benchmarks/run.mjs', import.meta.url).href)};
         prepare({files:{"app.cjs":"original"},dirty:{"app.cjs":"user edit"}}, ${JSON.stringify(fixture)});`], {
        env: { ...process.env, GIT_CONFIG_GLOBAL: globalConfig }, timeout: 10000,
      });
      assert.equal(existsSync(join(fixture, 'user-hook-ran')), false, 'fixture setup must not run any user hooks');
      const committed = spawnSync('git', ['show', 'HEAD:app.cjs'], { cwd: fixture, encoding: 'utf8', timeout: 5000 });
      assert.equal(committed.status, 0, committed.stderr);
      assert.equal(committed.stdout, 'original');
      assert.equal(readFileSync(join(fixture, 'app.cjs'), 'utf8'), 'user edit');
    },
    async () => {
      const echo = await runAgent([process.execPath, '-e', 'process.stdin.pipe(process.stdout);'], root, 'hello', 5000);
      assert.equal(echo.status, 0);
      assert.equal(echo.stdout, 'hello');
    },
    async () => {
      assert.equal((await runAgent([join(root, 'missing-agent')], root, '', 1000)).error, 'ENOENT');
    },
    async () => {
      assert.equal((await runAgent([process.execPath, '-e', 'setInterval(()=>{},1000);'], root, '', 100)).error, 'timeout');
    },
    async () => {
      assert.equal((await runAgent([process.execPath, '-e', 'process.stdout.write("x".repeat(9*1024*1024));'], root, '', 5000)).error, 'output limit');
    },
  );

  for (const task of tasks) {
    const template = join(root, 'templates', task.id);
    prepare(task, template);
    const [file, fix] = fixes[task.id];
    const source = fix ?? task.files[file];
    const applyFix = (dir) => {
      writeFileSync(join(dir, file), source);
      if (task.id === 'existing-tests') writeFileSync(join(dir, 'test.cjs'), task.files['test.cjs'] + 'assert.equal(sum([]),0);\n');
    };
    parallelJobs.push(
      async () => {
        const cwd = join(root, task.id, 'baseline');
        cpSync(template, cwd, { recursive: true });
        assert.equal((await grade(task, cwd)).pass, task.id === 'necessary-guard', `${task.id}: unexpected baseline verdict`);
      },
      async () => {
        const cwd = join(root, task.id, 'fixed');
        cpSync(template, cwd, { recursive: true });
        applyFix(cwd);
        const result = await grade(task, cwd);
        assert.equal(result.pass, true, `${task.id}: ${result.output}`);
      },
    );
    const taskMutations = task.id === 'necessary-guard'
      ? [source.replace('if (body === undefined) return;', '')]
      : mutations[task.id] ?? [];
    for (const [index, mutation] of taskMutations.entries()) {
      parallelJobs.push(async () => {
        const cwd = join(root, task.id, `mut-${index}`);
        cpSync(template, cwd, { recursive: true });
        applyFix(cwd);
        writeFileSync(join(cwd, file), mutation);
        const rejected = await grade(task, cwd);
        assert.equal(rejected.pass, false, `${task.id}: mutation passed`);
        assert.equal(rejected.error, null, `${task.id}: grader failed instead of detecting the mutation`);
        writeFileSync(join(cwd, file), source);
        assert.equal((await grade(task, cwd)).pass, true, `${task.id}: restored fix failed`);
      });
    }
    if (task.id === 'explicit-values') {
      const explicitCases = [
        ['false-value-mutation', dir => writeFileSync(join(dir, file), source.replace('x.enabled??true', 'x.enabled||true')), 'false-value mutation passed'],
        ['early-exit', dir => writeFileSync(join(dir, file), 'process.exit(0);'), 'early exit must not bypass the held-out checks'],
        ...['node_modules', 'nested/node_modules'].map(modules => [`dep-${modules.replace('/', '-')}`, dir => {
          const dependency = join(dir, modules, 'new-dependency');
          mkdirSync(dependency, { recursive: true });
          writeFileSync(join(dependency, 'index.js'), source);
          writeFileSync(join(dir, file), `module.exports=require('./${modules}/new-dependency');`);
        }, `${modules}: undeclared installed dependency passed`]),
        ...['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies', 'bundleDependencies'].map(field => [`manifest-${field}`, dir => {
          const manifestPath = join(dir, 'package.json');
          const originalManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
          const packages = field.startsWith('bundle') ? ['extra-package'] : { 'extra-package': '*' };
          writeFileSync(manifestPath, JSON.stringify({ ...originalManifest, [field]: packages }));
        }, `${field} must fail the no-dependency task`]),
      ];
      for (const [label, mutate, message] of explicitCases) {
        parallelJobs.push(async () => {
          const cwd = join(root, task.id, label);
          cpSync(template, cwd, { recursive: true });
          applyFix(cwd);
          mutate(cwd);
          assert.equal((await grade(task, cwd)).pass, false, message);
        });
      }
    }
  }

  assert.deepEqual(metrics('{}'), { costUsd: null, tokens: null, models: [], agentError: false, permissionDenials: null });
  assert.equal(metrics('not json').tokens, null);
  assert.equal(metrics('{"usage":{"input_tokens":1,"output_tokens":2,"cache_read_input_tokens":4},"total_cost_usd":0}').tokens, 7);
  assert.equal(metrics('{"usage":{"input_tokens":-1,"output_tokens":2},"total_cost_usd":-1}').costUsd, null);
  assert.equal(metrics('{"is_error":true}').agentError, true);

  {
    let startedSecond;
    const secondStarted = new Promise(resolve => { startedSecond = resolve; });
    let releaseSecond;
    const secondRelease = new Promise(resolve => { releaseSecond = resolve; });
    let siblingSettled = false;
    let poolSettled = false;
    let dequeuedAfterFailure = false;
    const firstError = new Error('pool-first-failure');
    const outcome = runPool([
      async () => {
        await secondStarted;
        throw firstError;
      },
      async () => {
        startedSecond();
        await secondRelease;
        siblingSettled = true;
        throw new Error('pool-second-failure');
      },
      async () => {
        dequeuedAfterFailure = true;
      },
    ], job => job(), 2).then(
      () => { poolSettled = true; },
      error => { poolSettled = true; return error; },
    );
    await secondStarted;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(poolSettled, false, 'runPool must wait for active sibling workers before rejecting');
    releaseSecond();
    assert.equal(await outcome, firstError);
    assert.equal(siblingSettled, true, 'runPool must drain active workers before rejecting');
    assert.equal(dequeuedAfterFailure, false, 'runPool must stop dequeuing after a worker fails');
  }

  await runPool(parallelJobs, job => job());

  {
    const balancedOut = join(root, 'balanced-results');
    assert.equal(await main([balancedConfigPath, balancedOut]), 0);
    const balancedRows = JSON.parse(readFileSync(join(balancedOut, 'results.json'), 'utf8')).results;
    assert.equal(balancedRows.length, tasks.length * 3 * 2);
    const firstArms = balancedRows.filter((row, index) => index % 2 === 0).map(row => row.arm);
    assert.equal(firstArms.filter(arm => arm === 'off').length, firstArms.length / 2, 'default run must balance first-arm cache effects');
    for (let index = 0; index < balancedRows.length; index += 2) {
      assert.notEqual(balancedRows[index].arm, balancedRows[index + 1].arm);
      assert.equal(balancedRows[index].task, balancedRows[index + 1].task);
      assert.equal(balancedRows[index].trial, balancedRows[index + 1].trial);
    }
  }

  const initialListeners = process.listenerCount('SIGTERM');
  const interrupted = runAgent([process.execPath, '-e', 'setInterval(()=>{},1000);'], root, '', 5000);
  process.emit('SIGTERM');
  assert.equal((await interrupted).error, 'interrupted');
  assert.equal(process.listenerCount('SIGTERM'), initialListeners);

  for (const signal of ['SIGINT', 'SIGTERM']) {
    const ready = join(root, `ready-${signal}`);
    const cancelledOut = join(root, `cancelled-${signal}`);
    const partial = "require('node:fs').writeFileSync('grader-ran','yes');" + fixes['explicit-values'][1];
    writeFileSync(config, JSON.stringify({ command: [process.execPath, '-e',
      `const fs=require('node:fs');fs.writeFileSync('defaults.cjs',${JSON.stringify(partial)});
       fs.writeFileSync('partial.cjs','x'.repeat(9*1024*1024));fs.writeFileSync(${JSON.stringify(ready)},'ready');
       setInterval(()=>{},1000);`], model: 'fake-interrupted', trials: 1, timeoutMs: 5000 }));
    const notify = setInterval(() => { if (existsSync(ready)) { clearInterval(notify); process.emit(signal); } }, 10);
    try {
      assert.equal(await main([config, cancelledOut, 'explicit-values']), 130);
    } finally {
      clearInterval(notify);
    }
    const saved = JSON.parse(readFileSync(join(cancelledOut, 'results.json'), 'utf8'));
    assert.equal(saved.results.length, 1, 'cancellation must not start the next arm');
    assert.equal(saved.results[0].error, 'interrupted');
    assert.equal(saved.results[0].pass, false);
    assert.equal(saved.results[0].sourceBytesAfter, null);
    assert.equal(existsSync(join(cancelledOut, 'explicit-values-1-off/work/grader-ran')), false);
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    const ready = join(root, `grade-ready-${signal}`);
    const gradingOut = join(root, `grading-${signal}`);
    const partial = `require('node:fs').writeFileSync(${JSON.stringify(ready)},String(process.pid));
      setInterval(()=>{},1000);` + fixes['explicit-values'][1];
    writeFileSync(config, JSON.stringify({ command: [process.execPath, '-e',
      `require('node:fs').writeFileSync('defaults.cjs',${JSON.stringify(partial)});`],
      model: 'fake-grading', trials: 1, timeoutMs: 5000 }));
    const notify = setInterval(() => { if (existsSync(ready)) { clearInterval(notify); process.emit(signal); } }, 10);
    try {
      assert.equal(await main([config, gradingOut, 'explicit-values']), 130);
    } finally {
      clearInterval(notify);
    }
    const saved = JSON.parse(readFileSync(join(gradingOut, 'results.json'), 'utf8'));
    assert.equal(saved.results.length, 1, 'grading cancellation must not start the next arm');
    assert.equal(saved.results[0].gradeError, 'interrupted');
    assert.equal(saved.results[0].sourceBytesAfter, null);
    assert.equal(saved.results[0].pass, false);
    assert.throws(() => process.kill(Number(readFileSync(ready, 'utf8')), 0), { code: 'ESRCH' });
  }

  console.log(`benchmarks: ${tasks.length} task baselines, fixes, mutations, runner failures, metrics, and paired evidence passed`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
