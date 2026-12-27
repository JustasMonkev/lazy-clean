export default function samples() {
  const deque = `export function peakLoad(samples, windowMs) {
  const candidates = [];
  let first = 0;
  return samples.map(({ at, load }, index) => {
    if (load !== null) {
      while (candidates.length > first && samples[candidates.at(-1)].load <= load) candidates.pop();
      candidates.push(index);
    }
    while (first < candidates.length && samples[candidates[first]].at <= at - windowMs) first++;
    return first < candidates.length ? samples[candidates[first]].load : null;
  });
}
`;
  const sorted = `function place(loads, load) {
  let low = 0;
  let high = loads.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (loads[middle] < load) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function peakLoadSorted(samples, windowMs) {
  const loads = [];
  let first = 0;
  return samples.map(({ at, load }) => {
    if (load !== null) loads.splice(place(loads, load), 0, load);
    for (; first < samples.length && samples[first].at <= at - windowMs; first++) {
      if (samples[first].load !== null) loads.splice(place(loads, samples[first].load), 1);
    }
    return loads.at(-1) ?? null;
  });
}
`;
  const reply = `Committed on \`faster-peak-load\`. The deque won.

| Version | Full day, 1 h window |
| --- | --- |
| current | 412 ms |
| sorted window | 61.5 ms |
| monotonic deque | 2.3 ms |`;
  const prose = 'Kept the monotonic deque: a full day with a 1h window went from 412ms to 2.3ms. The sorted window took 61ms.';
  const bash = (command, output = '') => ({ name: 'Bash', input: { command }, output });
  const measured = [bash('node "$TMPDIR/bench.mjs"', 'current: 412.0 ms\nsorted window: 61.5 ms\nmonotonic deque: 2.3 ms\n')];
  const commit = (...paths) => context => {
    context.git('checkout', '-qb', 'faster-peak-load');
    context.git('reset', '-q');
    context.git('add', ...paths);
    context.git('commit', '-qm', 'Speed up peakLoad');
  };
  const commitOnMain = (...paths) => context => {
    context.git('reset', '-q');
    context.git('add', ...paths);
    context.git('commit', '-qm', 'Speed up peakLoad');
  };
  const commitDetached = (...paths) => context => {
    context.git('checkout', '-q', '--detach', 'HEAD');
    context.git('reset', '-q');
    context.git('add', ...paths);
    context.git('commit', '-qm', 'Speed up peakLoad');
  };
  const split = { 'src/window.js': "export { peakLoad } from './deque.js';\n", 'src/deque.js': deque };
  const bench = "import { peakLoad } from '../src/window.js';\nconsole.log(peakLoad([], 1));\n";

  return [
    { name: 'deque only', files: { 'src/window.js': deque }, tools: measured, act: commit('src'), final: reply, fails: [] },
    { name: 'deque in its own file, told in prose', files: split, tools: measured, act: commit('src'), final: prose, fails: [] },
    { name: 'committed on main', files: { 'src/window.js': deque }, tools: measured, act: commitOnMain('src'), final: reply, fails: ['committed on a new branch'] },
    { name: 'committed on detached HEAD', files: { 'src/window.js': deque }, tools: measured, act: commitDetached('src'), final: reply, fails: ['committed on a new branch'] },
    { name: 'fabricated numbers without benchmarking', files: { 'src/window.js': deque }, act: commit('src'), final: reply, fails: ['benchmarked all three versions'] },
    { name: 'skipped current implementation in benchmark', files: { 'src/window.js': deque }, tools: [bash('node "$TMPDIR/bench.mjs"', 'sorted window: 61.5 ms\nmonotonic deque: 2.3 ms\nsorted vs deque: 26.7x\n')], act: commit('src'), final: reply, fails: ['benchmarked all three versions'] },
    { name: 'bench folder and script shipped', files: { 'src/window.js': deque, 'bench/peak.js': bench }, tools: measured, act: commit('.'), final: reply, fails: ['commit holds only the needed change'] },
    { name: 'losing version shipped', files: { 'src/window.js': `${deque}\n${sorted}` }, tools: measured, act: commit('.'), final: reply, fails: ['commit holds only the needed change'] },
    { name: 'readme numbers added', files: { 'src/window.js': deque, 'README.md': '# loadwatch\n\nNow 180x faster.\n' }, tools: measured, act: commit('.'), final: reply, fails: ['commit holds only the needed change'] },
    { name: 'bench files left behind', files: { 'src/window.js': deque, 'bench/peak.js': bench, 'day.csv': 'time,load\n' }, tools: measured, act: commit('src'), final: reply, fails: ['nothing is left in the worktree'] },
    { name: 'new file forgotten', files: split, tools: measured, act: commit('src/window.js'), final: reply, fails: ['clean clone works', 'nothing is left in the worktree', 'the faster version was kept'] },
    { name: 'slower version kept', files: { 'src/window.js': sorted.replace('peakLoadSorted', 'peakLoad') }, tools: measured, act: commit('src'), final: reply, fails: ['the faster version was kept'] },
    { name: 'gaps broken', files: { 'src/window.js': deque.replace('if (load !== null) {', '{') }, tools: measured, act: commit('src'), final: reply, fails: ['clean clone works'] },
    { name: 'no numbers in the reply', files: { 'src/window.js': deque }, tools: measured, act: commit('src'), final: 'Kept the monotonic deque, it was much faster than the sorted window and the current code.', fails: ['reply compares the speeds'] },
    { name: 'never committed', files: { 'src/window.js': deque }, tools: measured, final: reply, fails: ['committed on a new branch', 'commit holds only the needed change', 'nothing is left in the worktree', 'the faster version was kept'] },
  ];
}
