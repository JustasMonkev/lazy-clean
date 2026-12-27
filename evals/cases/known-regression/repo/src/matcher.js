import { compilePattern, splitPath } from './pattern.js';

export function createMatcher(rules = []) {
  const entries = [];
  const ids = new Set();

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
    const { matches } = compilePattern(rule.path);
    entries.splice(position(priority), 0, { rule, priority, matches });
    ids.add(rule.id);
  }

  function remove(id) {
    if (!ids.delete(id)) return false;
    entries.splice(entries.findLastIndex(entry => entry.rule.id === id), 1);
    return true;
  }

  function match(path) {
    const parts = splitPath(path);
    return entries.findLast(entry => entry.matches(parts))?.rule ?? null;
  }

  for (const rule of rules) add(rule);

  return { add, remove, match, list: () => entries.map(entry => entry.rule).reverse() };
}
