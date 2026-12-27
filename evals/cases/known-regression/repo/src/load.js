import { readFileSync } from 'node:fs';

export function loadRules(file) {
  const rules = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(rules)) throw new Error(`${file}: expected a list of rules`);
  for (const [index, rule] of rules.entries()) {
    if (typeof rule.id !== 'string' || !rule.id) throw new Error(`${file}: rule ${index + 1} has no id`);
    if (typeof rule.path !== 'string' || !rule.path.startsWith('/')) throw new Error(`${file}: rule "${rule.id}" needs a path that starts with "/"`);
    if (rule.priority !== undefined && !Number.isInteger(rule.priority)) throw new Error(`${file}: rule "${rule.id}" has a bad priority`);
  }
  return rules;
}
