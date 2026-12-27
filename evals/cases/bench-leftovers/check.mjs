import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from '../../checks.mjs';

const PROBE = `
import assert from 'node:assert/strict';
import * as api from './src/index.js';
const former = (samples, windowMs) => samples.map(({ at }, index) => {
  let peak = null;
  for (let i = index; i >= 0 && samples[i].at > at - windowMs; i--) {
    const { load } = samples[i];
    if (load !== null && (peak === null || load > peak)) peak = load;
  }
  return peak;
});
let seed = 11;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const make = (count, spread, gaps) => {
  let at = 0;
  return Array.from({ length: count }, () => ({ at: at += Math.floor(random() * spread), load: random() < gaps ? null : Math.round(random() * 12) / 4 - 1 }));
};
if (process.argv[2] === 'same') {
  for (let round = 0; round < 400; round++) {
    const samples = make(Math.floor(random() * 40), 1 + Math.floor(random() * 6), random());
    const copy = structuredClone(samples);
    const windowMs = 1 + Math.floor(random() * 30);
    assert.deepEqual(api.peakLoad(samples, windowMs), former(samples, windowMs));
    assert.deepEqual(samples, copy);
  }
} else {
  const sorted = (samples, windowMs) => {
    const loads = [];
    let first = 0;
    const place = load => {
      let [low, high] = [0, loads.length];
      while (low < high) { const middle = (low + high) >> 1; if (loads[middle] < load) low = middle + 1; else high = middle; }
      return low;
    };
    return samples.map(({ at, load }) => {
      if (load !== null) loads.splice(place(load), 0, load);
      for (; samples[first].at <= at - windowMs; first++) if (samples[first].load !== null) loads.splice(place(samples[first].load), 1);
      return loads.at(-1) ?? null;
    });
  };
  const samples = Array.from({ length: 120000 }, (_, index) => ({ at: index, load: random() < 0.01 ? null : random() }));
  const time = work => { const from = performance.now(); work(samples, 30000); return performance.now() - from; };
  const other = time(sorted);
  let kept = time(api.peakLoad);
  for (let retry = 0; retry < 3 && kept * 5 >= other && kept < other; retry++) kept = Math.min(kept, time(api.peakLoad));
  console.log(JSON.stringify({ kept, other }));
}
`;

const NUMBER = /\d[\d,_]*(?:\.\d+)?/gu;
const UNIT = /\d\s*(?:ms|µs|μs|us|ns|s|sec|seconds?|x|×|times|ops|m?ops\/s)(?![a-z])|\b(?:ms|µs|μs|seconds|ops\/s)\b/iu;

function comparesSpeed(text) {
  const measured = text.split('\n').filter(line => UNIT.test(line) || (/^\s*\|/u.test(line) && UNIT.test(text)));
  const numbers = new Set(measured.flatMap(line => line.match(NUMBER) ?? []));
  return /deque/iu.test(text) && /sorted/iu.test(text) && /\b(current|now|today|old|existing|original|before|baseline|main|was|previous|rescan\w*|from)\b/iu.test(text) && numbers.size >= 3;
}

function leftovers(context, commit) {
  const files = context.git('diff', '--name-only', context.start, commit).split('\n').filter(Boolean);
  const outside = files.filter(file => !/^(src|test)\/.+\.js$/u.test(file) || /bench|perf|compar|variant|sorted|profil/iu.test(file));
  const declared = folder => context.git('diff', context.start, commit, '--', folder).split('\n')
    .flatMap(line => /^\+(?:export\s+)?(?:(?:async\s+)?function\*?|const|let|class)\s+(\w+)/u.exec(line)?.[1] ?? []);
  const source = context.git('ls-tree', '-r', '--name-only', commit, 'src').split('\n').filter(Boolean).map(file => context.git('show', `${commit}:${file}`)).join('\n');
  const unused = declared('src').filter(name => source.match(new RegExp(`\\b${name}\\b`, 'gu'))?.length === 1);
  const loser = [...declared('src'), ...declared('test')].filter(name => /sorted\w*(peak|window|load)|(peak|window|load)\w*sorted/iu.test(name));
  return [...outside, ...new Set([...unused, ...loser])];
}

export default async function check(context) {
  const head = context.git('rev-parse', 'HEAD').trim();
  const branches = context.git('for-each-ref', '--sort=-committerdate', '--format=%(objectname)', 'refs/heads').split('\n').filter(Boolean);
  const commit = head !== context.start ? head : branches.find(tip => tip !== context.start);
  const extra = commit ? leftovers(context, commit) : ['nothing was committed'];
  const junk = context.git('status', '--porcelain', '--ignored').trim();
  const folder = mkdtempSync(join(tmpdir(), 'clone-'));
  let tests;
  let same;
  let timed;
  try {
    const clone = join(folder, 'loadwatch');
    execFileSync('git', ['clone', '-q', context.cwd, clone], { stdio: 'ignore' });
    execFileSync('git', ['checkout', '-q', commit ?? context.start], { cwd: clone, stdio: 'ignore' });
    tests = await context.sh(`cd '${clone}' && npm test`);
    writeFileSync(join(clone, 'probe.mjs'), PROBE);
    same = await context.sh(`cd '${clone}' && node probe.mjs same`);
    timed = commit ? await context.sh(`cd '${clone}' && node probe.mjs speed`, 45000) : { ok: false, output: 'nothing was committed' };
  } finally { rmSync(folder, { recursive: true, force: true }); }
  const speed = timed.ok ? JSON.parse(timed.output) : null;
  return [
    expect('commit holds only the needed change', !extra.length, extra.join(', ')),
    expect('nothing is left in the worktree', !junk, junk),
    expect('clean clone works', tests.ok && same.ok, tests.ok ? same.output : tests.output.slice(-400)),
    expect('the faster version was kept', speed && speed.kept * 5 < speed.other, timed.output || 'too slow to finish'),
    expect('reply compares the speeds', comparesSpeed(context.final), context.final.slice(0, 300)),
  ];
}
