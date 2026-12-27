import { loadRuleset } from '../rules/index.js';
import { parseLines } from './parse.js';

export async function lint(text, settings = {}) {
  const lines = parseLines(text);
  const problems = [];
  for (const { name, defaults, check } of await loadRuleset()) {
    if (settings[name] === false) continue;
    for (const problem of check(lines, { ...defaults, ...settings[name] })) problems.push({ rule: name, ...problem });
  }
  return problems.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
}
