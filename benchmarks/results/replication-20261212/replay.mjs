import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { replay } from '../../historical.mjs';
import { deterministic } from './cases.mjs';

const palette = {ink: '#000000', rose: '#ff0000', snow: '#ffffff'};
const units = {ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000, w: 604800000, y: 31557600000};

const actions = {
  A: (m, args) => m(...args),
  B: (m, x) => m.btoa(x),
  C: (m, args) => m.range(...args),
  D: (m, x) => m(x),
  E: (m, args) => m(...args),
  F: (m, x) => m(x),
  G: (m, x) => m.from(palette)(x).distance,
  H: (m, x) => m.toASCII(x),
};

const passes = {
  A: ([xs], value) => Number.isFinite(value) && value >= xs[0] && value <= xs.at(-1),
  B: (input, value) => value === Buffer.from(input, 'latin1').toString('base64'),
  C: ([a, b, text], value) => {
    const first = text.indexOf(a);
    const last = text.indexOf(b, first + 1);
    return a === b && first >= 0 && last >= 0 && isDeepStrictEqual(value, [first, last]);
  },
  D: (input, value) => value === input.replace(/\.\d+/, fraction => fraction.replace(/0+$/, '').replace(/^\.$/, '')),
  E: ([a, b], value) => value === isDeepStrictEqual(a, b),
  F: (input, value) => {
    const [, number, unit] = /^(-?\d*\.?\d+) *(ms|s|m|h|d|w|y)?$/i.exec(input);
    return value === Number(number) * units[unit?.toLowerCase() ?? 'ms'];
  },
  G: (input, value) => {
    const [r, g, b] = Buffer.from(input.slice(1), 'hex');
    const squared = [r ** 2 + g ** 2 + b ** 2, (255 - r) ** 2 + g ** 2 + b ** 2,
      (255 - r) ** 2 + (255 - g) ** 2 + (255 - b) ** 2];
    return value === Math.sqrt(Math.min(...squared));
  },
  H: (input, value) => value.startsWith(input.slice(0, input.indexOf('@') + 1)),
};

function check(key, [parent, fix], input) {
  if (key === 'C' && !Array.isArray(input)) return false;
  const after = actions[key](fix.default, input);
  if (!passes[key](input, after)) return false;
  let before;
  try {
    before = actions[key](parent.default, input);
  } catch (error) {
    if (key === 'B' && error.name === 'InvalidCharacterError') return true;
    if (key === 'E' && error instanceof TypeError) return true;
    throw error;
  }
  return !passes[key](input, before);
}

const controls = {
  A: [[[-1e308, 1e308], 0.5], [[1, 2], 0.5]],
  B: ['ÿ', 'a'],
  C: [['|', '|', 'a|b|'], ['(', ')', '(b)']],
  D: ['1.234e-10', '1.2000k'],
  E: [[null, {}], [null, null]],
  F: ['-2s', '2s'],
  G: ['#ff0000', '#ffffff'],
  H: ['é@example.org', 'a@bücher.de'],
};

function verify(key, pair) {
  const [positive, negative] = controls[key];
  assert.equal(check(key, pair, positive), true, key + ' regression');
  assert.equal(check(key, pair, negative), false, key + ' unchanged');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {scores, generated, hits} = await replay(import.meta.url, process.argv[2], deterministic(), check, verify);
  const ranks = {};
  for (const [name, cases] of Object.entries(hits)) {
    ranks[name] = Object.values(cases).map(row => row.indexOf(true) + 1).join('');
  }
  console.log(JSON.stringify({scores, generated, ranks}, null, 2));
}
