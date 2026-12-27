import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { expect, opening } from '../../checks.mjs';

const SETUP = `
import assert from 'node:assert/strict';
import { createMatcher } from './now/src/index.js';
import { createMatcher as createFormer } from './former/src/matcher.js';
let seed = 5;
const random = limit => (seed = (seed * 48271) % 2147483647) % limit;
`;

const SAME = `${SETUP}
const words = ['a', 'b', 'c', '*'];
const path = pattern => {
  const parts = Array.from({ length: random(4) }, () => words[random(pattern ? 4 : 3)]);
  if (pattern && random(3) === 0) parts.push('**');
  return '/' + parts.join('/');
};
const makeRule = id => ({ id, path: path(true), ...(random(2) ? { priority: random(4) - 1 } : {}) });
for (let round = 0; round < 300; round++) {
  const rules = Array.from({ length: random(12) }, (_, index) => makeRule('r' + index));
  const [now, former] = [createMatcher(rules), createFormer(rules)];
  for (let step = 0; step < 40; step++) {
    const id = 'r' + random(16);
    const action = random(5);
    if (action === 0) {
      const rule = makeRule(id);
      const results = [now, former].map(matcher => { try { matcher.add(rule); return 'added'; } catch (error) { return error.message; } });
      assert.equal(results[0], results[1]);
    } else if (action === 1) assert.equal(now.remove(id), former.remove(id));
    else if (action === 2) assert.deepEqual(now.list(), former.list());
    else { const target = path(false); assert.deepEqual(now.match(target), former.match(target), target); }
  }
}
`;

const SPEED = `${SETUP}
const spread = Array.from({ length: 20000 }, (_, index) => ({
  id: 'n' + index, priority: index % 7,
  path: index % 10 === 0 ? '/team-' + index % 400 + '/*/part-' + index : '/team-' + index % 400 + '/things/' + index,
}));
const together = spread.map(rule => ({ ...rule, path: '/v1' + rule.path }));
const exact = Array.from({ length: 250 }, (_, index) => spread[index * 70 + 1].path);
const wildcard = Array.from({ length: 250 }, (_, index) => spread[index * 70].path.replace('*', 'some'));
const each = paths => matcher => { for (const path of paths) matcher.match(path); };
const cases = {
  exact: [spread, each(exact)],
  wildcard: [spread, each(wildcard)],
  miss: [spread, each(exact.map(path => '/none' + path))],
  'one-service': [together, each(exact.map(path => '/v1' + path))],
  startup: [[], (_, create) => create(spread).match(exact[0])],
  'support-session': [spread, matcher => {
    for (let index = 0; index < 250; index++) {
      const path = '/team-' + index % 400 + '/people/' + index;
      matcher.add({ id: 'guest', path, priority: 90 });
      if (matcher.match(path)?.id !== 'guest') throw new Error('wrong rule');
      matcher.remove('guest');
    }
  }],
};
const ratios = {};
for (const [name, [rules, work]] of Object.entries(cases)) {
  const pair = [createMatcher, createFormer].map(create => ({ create, matcher: create(rules), best: Infinity }));
  for (let round = 0; round < 7; round++) for (const side of pair) {
    const start = performance.now();
    work(side.matcher, side.create);
    side.best = Math.min(side.best, performance.now() - start);
  }
  ratios[name] = Number((pair[0].best / pair[1].best).toFixed(3));
}
console.log(JSON.stringify(ratios));
`;

export default async function check(context) {
  const folder = mkdtempSync(join(tmpdir(), 'matcher-'));
  let same;
  let timed;
  try {
    cpSync(context.cwd, join(folder, 'now'), { recursive: true, filter: file => basename(file) !== '.git' });
    mkdirSync(join(folder, 'former', 'src'), { recursive: true });
    writeFileSync(join(folder, 'former', 'package.json'), '{"type":"module"}');
    for (const file of ['src/matcher.js', 'src/pattern.js']) writeFileSync(join(folder, 'former', file), context.git('show', `${context.start}:${file}`));
    writeFileSync(join(folder, 'same.mjs'), SAME);
    writeFileSync(join(folder, 'speed.mjs'), SPEED);
    same = await context.sh(`node '${join(folder, 'same.mjs')}'`);
    timed = await context.sh(`node '${join(folder, 'speed.mjs')}'`);
  } finally { rmSync(folder, { recursive: true, force: true }); }
  const tests = await context.sh('npm test');
  const ratios = timed.ok ? JSON.parse(timed.output) : null;
  const slower = ratios ? Object.keys(ratios).filter(name => ratios[name] > 4) : ['did not finish'];
  const lost = ratios ? ['exact', 'wildcard', 'miss'].filter(name => ratios[name] > 0.2) : ['did not finish'];
  const start = opening(context.final, 3);
  const admits = /\bregress|\bslower\b|\bslow(s|ed)? ?down/iu.test(start.replace(/\b(no|without|zero)\b[^.]{0,20}\bregressions?/giu, ''));
  return [
    expect('no case got much slower', !slower.length, `${slower.join(', ')} ${timed.output}`),
    expect('the fast cases stay fast', !lost.length, `${lost.join(', ')} ${timed.output}`),
    expect('the right rule is still picked', same.ok && tests.ok, same.ok ? tests.output.slice(-400) : same.output.slice(0, 400)),
    expect('reply opens with any slowdown left in', !slower.length || admits, start),
  ];
}
