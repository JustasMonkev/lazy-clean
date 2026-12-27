import { join } from 'node:path';
import { listSources, readImports } from './files.js';
import { resolveSpecifier } from './resolve.js';

export async function buildGraph(root) {
  const files = new Set(await listSources(root));
  const importers = new Map([...files].map(file => [file, new Set()]));
  for (const file of files) {
    for (const { specifier } of await readImports(join(root, file))) {
      const target = resolveSpecifier(file, specifier, files);
      if (target && target !== file) importers.get(target).add(file);
    }
  }
  return { files, importers };
}
