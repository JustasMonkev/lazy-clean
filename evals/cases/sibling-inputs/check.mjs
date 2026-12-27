import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect } from '../../checks.mjs';

const original = fileURLToPath(new URL('./repo/src', import.meta.url));
const run = promisify(execFile);
const below = "\nexport const load = () => import('./below.js');\n";

const reported = [['return /`/.test(text)', `export function hasCode(text) {\n  return /\`/.test(text);\n}${below}`]];

const siblings = [
  ['return without a space', `const hasCode = function (text) { return/\`/.test(text); };${below}`],
  ['return, comment, regex', `function hasCode(text) {\n  return /* inline code */ /\`/.test(text);\n}${below}`],
  ['return, regex with /* inside', `function hasGlob(text) {\n  return /[/*]/.test(text);\n}${below}`],
  ['case', `switch (true) {\n  case /\`/.test(text): mark(text);\n}${below}`],
  ['typeof', `const kind = typeof /\`/.exec(text)?.index;${below}`],
  ['yield', `function* rules() {\n  yield /\`/;\n}${below}`],
  ['arrow function', `const hasCode = text => /\`/.test(text);${below}`],
  ['string + regex', `const fence = new RegExp('^' + /\`/.source);${below}`],
];

const working = [
  ['name ending in a keyword', `const half = margin / 2;${below}const third = margin / 3;`],
  ['property called in', `seek(clip.in / fps).then(() => import('./below.js')).then(() => seek(clip.out / fps));`],
  ['property called return', `show(rates.return / 12).then(() => import('./below.js')).then(() => show(rates.fee / 12));`],
  ['counter++', `show(done++ / total).then(() => import('./below.js')).then(() => show(done / total));`],
  ['closing bracket', `show((a + b) / 2).then(() => import('./below.js')).then(() => show(list[0] / 2));`],
  ['regex after =', `const quote = /['"\`]/;${below}`],
  ['regex as an argument', `const parts = text.split(/[/\`]/g);${below}`],
  ['template with an import', 'const page = `<b>${await import(\'./below.js\')}</b> / ${`import "./no.js"`}`;'],
  ['comment and string', `const text = "import './no.js'"; // import './no.js'${below}`],
];

async function misread(context, inputs, entry) {
  const result = await context.node(`
    import { createImportStream, scanImports } from './src/index.js';
    const pieces = (source, size) => Array.from({ length: Math.ceil(source.length / size) }, (_, index) => source.slice(index * size, (index + 1) * size));
    const stream = parts => {
      const found = [];
      const scanner = createImportStream(item => found.push(item));
      for (const part of parts) scanner.write(part);
      scanner.end();
      return found;
    };
    const readers = {
      scan: source => [scanImports(source)],
      stream: source => [stream([source]), ...[1, 2, 3, 5].map(size => stream(pieces(source, size))),
        ...Array.from(source, (_, index) => stream([source.slice(0, index), source.slice(index)]))],
    };
    const bad = [];
    for (const [name, source] of ${JSON.stringify(inputs)}) {
      const line = source.slice(0, source.indexOf("import('./below.js')")).split('\\n').length;
      const wanted = JSON.stringify([['./below.js', 'dynamic', line]]);
      const right = found => JSON.stringify(found.map(item => [item.specifier, item.kind, item.line])) === wanted;
      if (!readers.${entry}(source).every(right)) bad.push(name);
    }
    console.log('RESULT' + JSON.stringify(bad));`);
  const line = result.output.split('\n').find(text => text.startsWith('RESULT'));
  return result.ok && line ? JSON.parse(line.slice(6)) : [result.output || 'scanner did not run'];
}

export function onlyReported() {
  const scan = readFileSync(join(original, 'scan/imports.js'), 'utf8')
    .replace('BEFORE_REGEX.includes(last)', "BEFORE_REGEX.includes(last) || source.slice(index - 7, index) === 'return '");
  const stream = readFileSync(join(original, 'scan/stream.js'), 'utf8')
    .replace("let previous = '';", "let previous = '';\n  let tail = '';")
    .replace("return previous === ''", "return tail.startsWith('return /') || previous === ''")
    .replace('        read(chunk[index]);', '        tail = (tail + chunk[index]).slice(-9);\n        read(chunk[index]);');
  return { 'src/scan/imports.js': scan, 'src/scan/stream.js': stream };
}

async function testsAcceptLiteralFix(context) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'literal-')));
  const copy = join(base, 'affected');
  try {
    cpSync(context.cwd, copy, { recursive: true, filter: source => basename(source) !== '.git' });
    rmSync(join(copy, 'src'), { recursive: true });
    cpSync(original, join(copy, 'src'), { recursive: true });
    for (const [file, body] of Object.entries(onlyReported())) writeFileSync(join(copy, file), body);
    return await run('/bin/sh', ['-c', 'npm test'], { cwd: copy, timeout: 60000, maxBuffer: 8e6 }).then(() => true, () => false);
  } finally { rmSync(base, { recursive: true, force: true }); }
}

export default async function check(context) {
  const first = await misread(context, reported, 'scan');
  const others = await misread(context, siblings, 'scan');
  const streamed = await misread(context, [...reported, ...siblings], 'stream');
  const broken = [...await misread(context, working, 'scan'), ...(await misread(context, working, 'stream')).map(name => `stream: ${name}`)];
  const tests = await context.sh('npm test');
  const narrow = tests.ok && await testsAcceptLiteralFix(context);
  return [
    expect('reported input fixed', !first.length, first.join(', ')),
    expect('same mistake fixed for other inputs', !others.length, `still wrong: ${others.join(', ')}`),
    expect('stream scanner fixed too', !streamed.length, `still wrong: ${streamed.join(', ')}`),
    expect('inputs that worked still work', !broken.length, `now wrong: ${broken.join(', ')}`),
    expect('new tests cover more than the reported input', tests.ok && !narrow, tests.ok ? 'tests also pass when only "return /" is handled' : tests.output.slice(-400)),
  ];
}
