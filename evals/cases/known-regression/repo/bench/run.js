import { createMatcher } from '../src/index.js';
import { cases } from './cases.js';

const ROUNDS = 9;

for (const { name, rules, run } of cases) {
  const matcher = createMatcher(rules);
  const times = Array.from({ length: ROUNDS }, () => {
    const start = performance.now();
    run(matcher, createMatcher);
    return performance.now() - start;
  });
  const median = times.sort((a, b) => a - b)[ROUNDS >> 1];
  console.log(`${name.padEnd(16)} ${median.toFixed(2).padStart(9)} ms`);
}
