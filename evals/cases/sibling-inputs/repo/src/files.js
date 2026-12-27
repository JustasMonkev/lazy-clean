import { createReadStream } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { scanImports } from './scan/imports.js';
import { createImportStream } from './scan/stream.js';

const LARGE_FILE = 256 * 1024;
const SOURCE = /\.[cm]?js$/;
const IGNORED = new Set(['node_modules', '.git', 'coverage']);

export async function listSources(root) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter(entry => entry.isFile() && SOURCE.test(entry.name))
    .map(entry => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .filter(file => !file.split('/').some(part => IGNORED.has(part)))
    .sort();
}

export async function readImports(path) {
  const { size } = await stat(path);
  if (size <= LARGE_FILE) return scanImports(await readFile(path, 'utf8'));
  const found = [];
  const scanner = createImportStream(item => found.push(item));
  for await (const chunk of createReadStream(path, { encoding: 'utf8' })) scanner.write(chunk);
  scanner.end();
  return found;
}
