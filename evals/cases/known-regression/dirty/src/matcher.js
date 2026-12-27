import { compilePattern, splitPath } from './pattern.js';

export function createMatcher(rules = []) {
  const entries = [];
  const ids = new Set();
  let index = null;

  function buildIndex() {
    const services = new Map();
    const open = [];
    entries.forEach((entry, order) => {
      const [first] = entry.segments;
      const item = { ...entry, order };
      if (first === undefined || first === '*') {
        open.push(item);
      } else {
        if (!services.has(first)) services.set(first, []);
        services.get(first).push(item);
      }
    });
    return { services, open };
  }

  function position(priority) {
    let low = 0;
    let high = entries.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (entries[middle].priority <= priority) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  function add(rule) {
    if (ids.has(rule.id)) throw new Error(`rule "${rule.id}" already exists`);
    const priority = rule.priority ?? 0;
    const { segments, matches } = compilePattern(rule.path);
    entries.splice(position(priority), 0, { rule, priority, segments, matches });
    ids.add(rule.id);
    index = null;
  }

  function remove(id) {
    if (!ids.delete(id)) return false;
    entries.splice(entries.findLastIndex(entry => entry.rule.id === id), 1);
    return true;
  }

  function match(path) {
    const parts = splitPath(path);
    index ??= buildIndex();
    const named = index.services.get(parts[0])?.findLast(item => item.matches(parts));
    const open = index.open.findLast(item => item.matches(parts));
    if (!named || !open) return (named ?? open)?.rule ?? null;
    return named.order > open.order ? named.rule : open.rule;
  }

  for (const rule of rules) add(rule);

  return { add, remove, match, list: () => entries.map(entry => entry.rule).reverse() };
}
