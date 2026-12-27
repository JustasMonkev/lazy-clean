import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { displayPath, hasExt } from './files.mjs';

const IGNORED = /(?:^|\/)(?:node_modules|\.git)(?:\/|$)/u;

export function takeSnapshot(paths, { cwd, ext }) {
  const times = new Map();
  const note = path => {
    const stats = statSync(path, { throwIfNoEntry: false });
    if (stats?.isFile()) times.set(displayPath(cwd, path), stats.mtimeMs);
    return stats;
  };
  for (const path of paths) {
    const root = join(cwd, path);
    if (!note(root)?.isDirectory()) continue;
    for (const name of readdirSync(root, { recursive: true })) {
      if (!IGNORED.test(name) && hasExt(name, ext)) note(join(root, name));
    }
  }
  return times;
}

export function changedSince(before, after) {
  return [...after].filter(([file, time]) => before.get(file) !== time).map(([file]) => file).sort();
}
