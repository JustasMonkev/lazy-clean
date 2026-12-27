import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const source = new URL('../src/', import.meta.url);

export function buildId() {
  const hash = createHash('sha256');
  for (const name of readdirSync(source, { recursive: true }).filter(file => file.endsWith('.js')).sort()) {
    hash.update(`${name}\0`).update(readFileSync(new URL(name, source))).update('\0');
  }
  return hash.digest('hex').slice(0, 12);
}
