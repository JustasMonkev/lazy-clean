import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { UsageError } from './usage.mjs';

const SKIP = new Set(['node_modules', '.git']);

export const hasExt = (file, ext) => ext.some(ending => file.endsWith(`.${ending}`));

export const displayPath = (cwd, path) => relative(cwd, path).split(sep).join('/');

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (SKIP.has(entry.name)) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walk(path);
    return entry.isFile() ? [path] : [];
  });
}

export function resolveFiles(paths, { cwd = process.cwd(), ext }) {
  const files = new Set();
  for (const path of paths) {
    const full = join(cwd, path);
    if (!existsSync(full)) throw new UsageError(`no such file or folder: ${path}`);
    const found = statSync(full).isDirectory() ? walk(full).filter(file => hasExt(file, ext)) : [full];
    for (const file of found) files.add(displayPath(cwd, file));
  }
  return [...files].sort();
}
