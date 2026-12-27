import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function loadConfig(folder, known) {
  const file = join(folder, 'docnit.json');
  if (!existsSync(file)) return {};
  let config;
  try {
    config = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`docnit.json is not valid JSON: ${error.message}`);
  }
  const rules = config.rules ?? {};
  for (const name of Object.keys(rules)) {
    if (!known.includes(name)) throw new Error(`docnit.json: unknown rule "${name}"`);
  }
  return rules;
}
