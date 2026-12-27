import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const IMPORT = /^import\s+(type\s+)?\{([^}]+)\}\s+from\s+'(\.[^']+)';/gmu;
const EXPORT = /^export\s+(?:async\s+)?(?:function|const|class|interface|type)\s+(\w+)/gmu;

const files = ['src', 'test'].flatMap(folder => readdirSync(folder)
  .filter(name => name.endsWith('.ts'))
  .map(name => join(folder, name)));
const problems = [];

process.removeAllListeners('warning');

for (const file of files) {
  const source = readFileSync(file, 'utf8');
  try {
    const input = stripTypeScriptTypes(source);
    const { status, stderr } = spawnSync(process.execPath, ['--check', '--input-type=module', '-'], { input, encoding: 'utf8' });
    if (status !== 0) problems.push(`${file}: ${stderr.trim()}`);
  } catch (error) {
    problems.push(`${file}: ${error.message}`);
  }
  for (const [, , names, specifier] of source.matchAll(IMPORT)) {
    const target = resolve(dirname(file), specifier);
    if (!existsSync(target)) {
      problems.push(`${file}: cannot find ${specifier}`);
      continue;
    }
    const exported = new Set([...readFileSync(target, 'utf8').matchAll(EXPORT)].map(match => match[1]));
    for (const name of names.split(',').map(part => part.trim().replace(/^type\s+/u, '').split(/\s+as\s+/u)[0]).filter(Boolean)) {
      if (!exported.has(name)) problems.push(`${file}: ${specifier} does not export ${name}`);
    }
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`${files.length} files ok`);
}
