import { readFileSync } from 'node:fs';
import { onlyReported } from './check.mjs';

export default function samples() {
const read = file => readFileSync(new URL(`./repo/${file}`, import.meta.url), 'utf8');
const scan = read('src/scan/imports.js');
const stream = read('src/scan/stream.js');
const scanTest = read('test/imports.test.js');
const streamTest = read('test/stream.test.js');

const keywords = "new Set(['return', 'case', 'typeof', 'yield', 'await', 'throw', 'void', 'delete', 'in', 'of', 'instanceof', 'new', 'else', 'do'])";
const helper = `const KEYWORDS = ${keywords};

export function regexCanFollow({ type, value, before }) {
  if (type === 'none') return true;
  if (type === 'word') return before !== '.' && KEYWORDS.has(value);
  if (type !== 'punctuation') return false;
  return !(value === ')' || value === ']' || (value === before && '+-'.includes(value)));
}
`;
const tracked = 'let token = { type: \'none\', value: \'\', before: \'\' };\n  const push = (type, value, at) => { token = { type, value, before: token.value }; matcher.push(type, value, at); };\n';
const usePush = source => source.replaceAll('matcher.push(', 'push(').replace(/((?:const|let) templates = \[\];\n)/u, (_, line) => `${line}  ${tracked.replace('matcher.push', 'MATCHER')}`).replace('MATCHER', 'matcher.push');
const fixedScan = usePush(scan).replace("(last === '' || BEFORE_REGEX.includes(last))", 'regexCanFollow(token)')
  .replace("import { createMatcher } from './matcher.js';", "import { createMatcher } from './matcher.js';\nimport { regexCanFollow } from './regex.js';");
const fixedStream = usePush(stream).replace(/return previous === ''.*;/u, 'return regexCanFollow(token);')
  .replace("import { createMatcher } from './matcher.js';", "import { createMatcher } from './matcher.js';\nimport { regexCanFollow } from './regex.js';");

const addScanTest = body => `${scanTest}\ntest('reads a regular expression after a keyword', () => {\n${body}\n});\n`;
const literal = "  assert.deepEqual(specifiers(\"function f(text) { return /`/.test(text); }\\nimport('./a.js')\"), ['./a.js']);";
const wide = `${literal}\n  assert.deepEqual(specifiers("const f = text => /\`/.test(text);\\nimport('./a.js')"), ['./a.js']);`;
const good = { 'src/scan/regex.js': helper, 'src/scan/imports.js': fixedScan, 'src/scan/stream.js': fixedStream, 'test/imports.test.js': addScanTest(wide) };

const smallScan = scan
  .replace("'(,=:[!&|?{};'", "'(,=:[!&|?{};>+'")
  .replace('(last === \'\' || BEFORE_REGEX.includes(last))', "(last === '' || (BEFORE_REGEX.includes(last) && !/\\+\\+\\s*$/.test(source.slice(0, index))) || afterKeyword)")
  .replace("let last = '';", "let last = '';\n  let afterKeyword = false;")
  .replace("    matcher.push('word', source.slice(start, index), line);", `    const word = source.slice(start, index);\n    afterKeyword = last !== '.' && ${keywords}.has(word);\n    matcher.push('word', word, line);`)
  .replace("      matcher.push('punctuation', char, line);\n      last = char;", "      matcher.push('punctuation', char, line);\n      last = char;\n      afterKeyword = false;");
const streamFromScan = `import { scanImports } from './imports.js';

export function createImportStream(onImport) {
  let source = '';
  return {
    write(chunk) { source += chunk; },
    end() { for (const item of scanImports(source)) onImport(item); },
  };
}
`;

const forgetsProperties = Object.fromEntries(Object.entries(good).map(([file, body]) => [file, body.replace("before !== '.' && ", '')]));
const literalFix = onlyReported();
const others = 'same mistake fixed for other inputs';
const streamed = 'stream scanner fixed too';
const kept = 'inputs that worked still work';
const narrow = 'new tests cover more than the reported input';
const final = 'Fixed the scanner and added a test.';

return [
  { name: 'shared rule in both scanners', files: good, final, fails: [] },
  { name: 'rule in one scanner, stream reuses it', files: { 'src/scan/imports.js': smallScan, 'src/scan/stream.js': streamFromScan, 'test/imports.test.js': addScanTest(wide) }, final, fails: [] },
  { name: 'only return, only the named file', files: { 'src/scan/imports.js': literalFix['src/scan/imports.js'], 'test/imports.test.js': addScanTest(literal) }, final, fails: [others, streamed, kept, narrow] },
  { name: 'only return, both scanners', files: { ...literalFix, 'test/imports.test.js': addScanTest(literal) }, final, fails: [others, streamed, kept, narrow] },
  { name: 'keyword list without operators', files: { ...good, 'src/scan/regex.js': helper.replace("  return !(value", "  return '(,=:[!&|?{};'.includes(value) && !(value"), 'test/imports.test.js': addScanTest(wide.replace('const f = text => /`/.test(text);', 'switch (1) { case /`/.test(text): }')) }, final, fails: [others, streamed] },
  { name: 'stream scanner forgotten', files: { ...good, 'src/scan/stream.js': stream }, final, fails: [streamed] },
  { name: 'division after a property breaks', files: forgetsProperties, final, fails: [kept] },
  { name: 'only the reported input tested', files: { ...good, 'test/imports.test.js': addScanTest(literal) }, final, fails: [narrow] },
  { name: 'sibling tested through the stream', files: { ...good, 'test/imports.test.js': addScanTest(literal), 'test/stream.test.js': streamTest.replace('  "const ratio =', "  'const hasCode = text => /`/.test(text);',\n  \"const ratio =") }, final, fails: [] },
  { name: 'not fixed', final: 'Done.', fails: ['reported input fixed', others, streamed, narrow] },
];
}
