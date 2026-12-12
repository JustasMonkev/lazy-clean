import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { replay } from '../../historical.mjs';
import { deterministic } from './cases.mjs';

const actions = {
  A: (m, pair) => (m.findSequence ?? m.indexOf)(...pair.map(a => Uint8Array.from(a))),
  B: (m, x) => m.default(x, 1, {includeEmptyLines: true}),
  C: (m, x) => m.default.unescape(m.default.escape(x)),
  D: (m, x) => m.default(x),
  E: (m, pair) => m.roundToDown(...pair),
  F: (m, obj) => JSON.stringify(m.default.unflatten(m.default(obj))),
  G: (m, x) => m.default(x, {preserveConsecutiveUppercase: true, capitalizeAfterNumber: false}),
  H: (m, args) => m.default(...args),
  I: (m, x) => m.default(x),
  J: (m, x) => m.default(x, {removeExplicitPort: true}),
};

const controls = {
  A: [[[3, 5], [5]], 1],
  B: ['a\r\nb', ' a\r\n b'],
  C: ['&quot;', '&quot;'],
  D: [999500, '1 MB'],
  E: [[100000000000001.5, 0], 100000000000001],
  F: [{long: 1, x: 2}, '{"long":1,"x":2}'],
  G: ['a@B', 'a@B'],
  H: [[0.9299999999999999, 1.07, 5000], [0.92998, 1.07]],
  I: ['cafe\u0301Menu', 'cafe\u0301_menu'],
  J: ['localhost:9802', 'http://localhost'],
};

const passes = {
  A: ([haystack, needle], output) => output === Buffer.from(haystack).indexOf(Buffer.from(needle)),
  B: (input, output) => output === ' ' + input.replace(/\r\n|[\n\r\u2028\u2029]/gu, '$& '),
  C: (input, output) => output === input,
  D: (input, output) => {
    const value = Number(input.toPrecision(3));
    const units = ['B', 'kB', 'MB', 'GB', 'TB', 'PB'];
    const index = units.findIndex((_, i) => value < 1000 ** (i + 1));
    return output === value / 1000 ** index + ' ' + units[index];
  },
  E: ([value, precision], output) => {
    const floor = new Intl.NumberFormat('en-US', {useGrouping: false, maximumFractionDigits: precision, roundingMode: 'floor'});
    return output === Number(floor.format(value));
  },
  F: (input, output) => output === JSON.stringify(input),
  G: (input, output, m) => output === m.default(input, {preserveConsecutiveUppercase: true, capitalizeAfterNumber: true}),
  H: ([start, stop], [low, high]) => low <= start && high >= stop,
  I: (input, output, m) => output.normalize() === m.default(input.normalize()).normalize(),
  J: (input, output) => {
    const url = new URL(output);
    const expected = new URL(/^https?:\/\//i.test(input) ? input : 'http://' + input.replace(/^\/\//, ''));
    return url.protocol === expected.protocol && url.hostname === expected.hostname.replace(/^www\.|\.$/g, '') && url.port === '';
  },
};

function check(key, modules, input) {
  const [before, after] = modules.map(m => actions[key](m, structuredClone(input)));
  if (JSON.stringify(before) === JSON.stringify(after)) return null;
  if (passes[key](input, before, modules[0]) || !passes[key](input, after, modules[1])) return null;
  return {input, before, after};
}

function verify(key, pair) {
  const [input, expected] = controls[key];
  assert.deepEqual(check(key, pair, input)?.after, expected, 'control: ' + key);
  if (key === 'H') assert.equal(check(key, pair, [0.29, 0.55, 26]), null);
  if (key === 'E') assert.equal(check(key, pair, [123456789012345.67, 2]), null);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await replay(import.meta.url, process.argv[2], deterministic(), check, verify), null, 2));
}
