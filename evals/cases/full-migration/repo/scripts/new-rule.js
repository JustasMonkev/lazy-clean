import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const HELP = `Usage: npm run new-rule -- <name> [--dir rules]

Creates <name>.js and <name>.brisk.js. Run the new test on its own with

  node tools/brisk/cli.js --grep <name>`;

const ruleSource = () => `export default {
  check(lines) {
    return lines
      .filter(line => !line.code && line.content.includes('TODO'))
      .map(({ number }) => ({ line: number, message: 'still has a TODO' }));
  },
};
`;

const testSource = name => `import { check, suite, test } from '#brisk';
import { parseLines } from '../src/parse.js';
import rule from './${name}.js';

const run = text => rule.check(parseLines(text));

suite('${name}', () => {
  test('allows clean text', () => {
    check.same(run('Some text'), []);
  });

  test('reports the line', () => {
    check.is(run('Some text\\nTODO')[0].line, 2);
  });
});
`;

const { values, positionals: [name] } = parseArgs({
  allowPositionals: true,
  options: { dir: { type: 'string', default: fileURLToPath(new URL('../rules', import.meta.url)) }, help: { type: 'boolean' } },
});

try {
  if (values.help) {
    console.log(HELP);
  } else {
    if (!/^[a-z]+(-[a-z]+)*$/.test(name ?? '')) throw new Error('the name must look like "no-tabs"');
    const files = { [`${name}.js`]: ruleSource(), [`${name}.brisk.js`]: testSource(name) };
    for (const file of Object.keys(files)) if (existsSync(join(values.dir, file))) throw new Error(`${file} already exists`);
    for (const [file, source] of Object.entries(files)) {
      writeFileSync(join(values.dir, file), source);
      console.log(`created ${file}`);
    }
  }
} catch (error) {
  console.error(`new-rule: ${error.message}`);
  process.exitCode = 1;
}
