import { isDeepStrictEqual } from 'node:util';
import { generateCases, selectCases } from '../skills/layz-test/scripts/generate.mjs';
import { mode, paths, quota, search, pages, validCases } from './challenges.mjs';

function transitions(states) {
  return states.flatMap((state, index) => index ? [state, states[index - 1] + ' → ' + state] : [state]);
}

function searchEvents(prefix) {
  const events = ['alpha', 'beta'];
  let issued = 0;
  for (const step of prefix) {
    if (typeof step === 'string') issued++;
  }
  for (let id = 0; id < issued; id++) {
    if (!prefix.includes(id)) events.push(id);
  }
  return events;
}

function display(events) {
  let issued = 0;
  let visible = null;
  for (const event of events) {
    if (typeof event === 'string') issued++;
    else if (event + 1 === issued) visible = event;
  }
  return visible;
}

function balances(requests) {
  let remaining = 5;
  return requests.map(amount => {
    if (amount > remaining) return 'RangeError';
    remaining -= amount;
    return remaining;
  });
}

function distinctPair(domain) {
  const pairs = generateCases(() => domain, {depth: 2, limit: 100});
  const [pair] = selectCases(pairs, input => input.length === 2 ? input : [], 1);
  return pair;
}

function bugInputs() {
  const runtime = ['off', 'lite', 'full', 'ultra'];
  const queries = generateCases(searchEvents, {depth: 3, limit: 100});
  const requests = generateCases(() => [1, 5, 6], {depth: 3, limit: 100});
  const [events] = selectCases(queries, input => transitions(input.map(event => typeof event)), 1);
  const [units] = selectCases(requests, input => transitions(['ok', ...balances(input).map(n => typeof n === 'number' ? 'ok' : 'error')]), 1);
  const settings = distinctPair([' Lite ', 'OFF', '', 'other']);
  const lines = distinctPair(['--count', '++count', '', 'value']);
  const numbers = distinctPair([1, 100, 2]);
  return [
    [mode, settings, settings.map(s => s.trim().toLowerCase()).find(s => runtime.includes(s)) ?? 'full'],
    [paths, lines, ['main', 'main']],
    [pages, numbers, Math.floor((numbers[0] - 1) / numbers[1]) + 1],
    [quota, units, balances(units)],
    [search, events, display(events)],
  ];
}

function reservation(input) {
  const ledger = new Map();
  return input.map(([id, n]) => {
    const spent = [...ledger.values()].reduce((total, units) => total + units, 0);
    if (ledger.has(id)) return ['repeat', 4 - spent];
    if (Number.isInteger(n) && n > 0 && spent + n <= 4) {
      ledger.set(id, n);
      return ['ok', 4 - spent - n];
    }
    return ['error', 4 - spent];
  });
}

function coverage([input, results]) {
  const features = transitions(results.map(([state]) => state));
  const previous = new Map();
  for (const [i, [id, n]] of input.entries()) {
    const [state, left] = results[i];
    features.push((id === '' ? 'empty:' : 'nonempty:') + state);
    if (previous.has(id)) features.push('same id: ' + previous.get(id) + ' → ' + state);
    previous.set(id, state);
    if (state === 'repeat') continue;
    if (state === 'ok') features.push(left === 0 ? 'full' : 'partial');
    else if (Number.isInteger(n)) features.push(n < 0 ? 'negative' : n === 0 ? 'zero' : 'over');
    else if (n > 0 && n <= left) features.push('fraction');
  }
  return features;
}

export function generateRows(kind, seeds = []) {
  const valid = validCases(kind, seeds) ?? [];
  if (kind === 'bugs') {
    const rows = [];
    for (const [subject, input, expected] of bugInputs()) {
      const proposed = valid.find(([name]) => name === subject.name);
      if (proposed) rows.push(proposed);
      else if (!isDeepStrictEqual(subject(input), expected)) rows.push([subject.name, input, expected]);
    }
    return rows;
  }
  const actions = ['', 'a'].flatMap(id => [-1, 0, 0.5, 1, 3, 4, 5].map(n => [id, n]));
  const traces = generateCases(() => actions, {depth: 3, limit: 3000});
  const generated = Array.from(traces, input => [input, reservation(input)]);
  const candidates = valid.filter(([input, expected]) => isDeepStrictEqual(expected, reservation(input)));
  return selectCases([...candidates, ...generated], coverage, 4);
}
