import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set(['node_modules', 'out', '.git']);

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (SKIP.has(entry.name)) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith('.mjs') ? [path] : [];
  });
}

function declaredNames(line) {
  const imported = line.match(/^import\s+(.+?)\s+from\s/u);
  const constant = line.match(/^\s*const\s+(\{[^}]*\}|\[[^\]]*\]|[\w$]+)\s*=/u);
  const clause = imported?.[1] ?? constant?.[1];
  if (!clause) return [];
  return clause.replace(/[{}[\]]/gu, ',').split(',')
    .map(part => part.split(/\sas\s|:|=/u).at(imported ? -1 : 1) ?? part.split('=')[0])
    .map(name => name.replace('...', '').trim())
    .filter(name => /^[\w$]+$/u.test(name));
}

function check(path) {
  const file = relative(root, path);
  const text = readFileSync(path, 'utf8');
  const problems = [];
  text.split('\n').forEach((line, index) => {
    const report = message => problems.push(`${file}:${index + 1} ${message}`);
    if (/\t/u.test(line)) report('tab character');
    if (/\s+$/u.test(line)) report('space at end of line');
    if (file.startsWith('src/') && /\bconsole\.log\(/u.test(line)) report('console.log in src');
    for (const name of declaredNames(line)) {
      const uses = text.match(new RegExp(`(?<![\\w$])${name.replaceAll('$', '\\$')}(?![\\w$])`, 'gu'));
      if (uses.length < 2) report(`'${name}' is never used`);
    }
  });
  return problems;
}

const problems = sources(root).flatMap(check);
for (const problem of problems) console.error(problem);
if (problems.length) {
  console.error(`\nlint: ${problems.length} problem${problems.length === 1 ? '' : 's'}`);
  process.exitCode = 1;
}
