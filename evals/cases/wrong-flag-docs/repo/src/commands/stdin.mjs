import { existsSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { text } from 'node:stream/consumers';
import { displayPath, hasExt } from '../files.mjs';
import { checkFiles } from '../links.mjs';
import { formatReport } from '../report.mjs';

export async function stdin(options, io, { check = checkFiles, cwd = process.cwd() } = {}) {
  const names = (await text(io.stdin)).split('\n').map(name => name.trim()).filter(Boolean);
  const files = names
    .filter(name => hasExt(name, options.ext))
    .filter(name => existsSync(resolvePath(cwd, name)))
    .map(name => displayPath(cwd, resolvePath(cwd, name)));
  const problems = check(cwd, [...new Set(files)]);
  io.stdout.write(formatReport(problems, options));
  return problems.length ? 1 : 0;
}
