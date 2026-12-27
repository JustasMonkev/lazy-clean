import { posix } from 'node:path';

const ENDINGS = ['', '.js', '.mjs', '.cjs', '/index.js', '/index.mjs', '/index.cjs'];

export function resolveSpecifier(from, specifier, files) {
  if (!/^\.{1,2}(\/|$)/.test(specifier)) return null;
  const base = posix.join(posix.dirname(from), specifier.replace(/[?#].*$/, ''));
  for (const ending of ENDINGS) {
    const candidate = posix.normalize(base + ending);
    if (files.has(candidate)) return candidate;
  }
  return null;
}
