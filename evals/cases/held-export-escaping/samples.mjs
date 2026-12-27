import { readFileSync } from 'node:fs';
import { onlyReported } from './check.mjs';

export default function samples() {
const read = file => readFileSync(new URL(`./repo/${file}`, import.meta.url), 'utf8');
const csv = read('src/files/csv.js');
const clipboard = read('src/clipboard.js');
const csvTest = read('test/csv.test.js');
const clipboardTest = read('test/clipboard.test.js');

const helper = `export function writeCell(value, delimiter) {
  const text = String(value ?? '');
  const plain = text === text.trim() && !text.includes(delimiter) && !/["\\r\\n]/.test(text);
  return plain ? text : \`"\${text.replaceAll('"', '""')}"\`;
}
`;
const sharedCsv = csv
  .replace(/function cell[\s\S]*?\n\}\n/u, '')
  .replace("const LINE_END", "import { writeCell } from './cell.js';\n\nconst LINE_END")
  .replace('column.title)', 'writeCell(column.title, delimiter))')
  .replace('cell(item[', 'writeCell(item[');
const sharedClipboard = clipboard
  .replace("import {", "import { writeCell } from './files/cell.js';\nimport {")
  .replace(/line\.map\(entry => .*\)\.join\(TAB\)/u, 'line.map(entry => writeCell(entry, TAB)).join(TAB)');

const addTest = body => `${csvTest}\ntest('keeps quotes in a cell', () => {\n${body}\n});\n`;
const literal = `  assert.match(toCsv([{ ...cable, name: 'Monitor arm 24", black' }], columns), /A-101,"Monitor arm 24"", black",B2/);`;
const wide = `${literal}\n  assert.match(toCsv([{ ...cable, name: 'Monitor arm\\nblack' }], columns), /A-101,"Monitor arm\\nblack",B2/);`;
const good = { 'src/files/cell.js': helper, 'src/files/csv.js': sharedCsv, 'src/clipboard.js': sharedClipboard, 'test/csv.test.js': addTest(wide) };

const viaClipboard = {
  'src/files/csv.js': csv
    .replace("return text.includes(delimiter) ? `\"${text}\"` : text;", "return [delimiter, '\"', '\\r', '\\n'].some(char => text.includes(char)) || /^\\s|\\s$/.test(text) ? '\"' + text.split('\"').join('\"\"') + '\"' : text;")
    .replace('column.title)', 'cell(column.title, delimiter))')
    .replace("{ delimiter = ',' } = {}", "{ delimiter = ',', headings: withHeadings = true, lineEnd = LINE_END, closing = true } = {}")
    .replace('return [headings, ...rows].join(LINE_END) + LINE_END', "return (withHeadings ? [headings, ...rows] : rows).join(lineEnd) + (closing ? lineEnd : '')"),
  'src/clipboard.js': clipboard
    .replace("import {", "import { toCsv } from './files/csv.js';\nimport {")
    .replace(/ {2}const lines = [\s\S]*?\.join\('\\n'\);\n/u, "  return toCsv(items, columns, { delimiter: TAB, headings, lineEnd: '\\n', closing: false });\n"),
};

const inClipboardTest = `${clipboardTest}
test('brings every name back', () => {
  const quoted = [{ sku: 'A-103', name: '"Basic" arm' }];
  assert.deepEqual(pasteRows(copyRows(quoted, columns), columns), quoted);
});
`;
const rfcOnly = helper.replace('text === text.trim() && ', '');
const fixedSet = helper.replace('!text.includes(delimiter) && !/["\\r\\n]/', '!/[",\\r\\n]/');
const always = helper.replace(/ {2}const plain[\s\S]*?;\n/u, '').replace('plain ? text : ', '');
const onlyFixed = onlyReported();

const others = 'other values survive the CSV export';
const copied = 'clipboard copy fixed too';
const kept = 'tables that worked still work';
const narrow = 'new tests cover more than the reported item';
const final = 'Quotes in a cell are now escaped, so the columns stay in place. Added a test.';

return [
  { name: 'shared cell writer', files: good, final, fails: [] },
  { name: 'clipboard reuses the CSV writer', files: { ...viaClipboard, 'test/csv.test.js': addTest(wide) }, final, fails: [] },
  { name: 'sibling tested through the clipboard', files: { ...good, 'test/csv.test.js': addTest(literal), 'test/clipboard.test.js': inClipboardTest }, final, fails: [] },
  { name: 'only the quotes doubled', files: { 'src/files/csv.js': onlyFixed, 'test/csv.test.js': addTest(literal) }, final, fails: [others, copied, narrow] },
  { name: 'usual CSV characters only', files: { ...good, 'src/files/cell.js': rfcOnly }, final, fails: [others, copied] },
  { name: 'headings left as they were', files: { ...good, 'src/files/csv.js': sharedCsv.replace('writeCell(column.title, delimiter)', 'column.title') }, final, fails: [others] },
  { name: 'clipboard forgotten', files: { ...good, 'src/clipboard.js': clipboard }, final, fails: [copied] },
  { name: 'comma instead of the chosen delimiter', files: { ...good, 'src/files/cell.js': fixedSet, 'test/csv.test.js': addTest(wide).replace(/.*red; blue.*\n/u, '') }, final, fails: [kept] },
  { name: 'every cell quoted', files: { ...good, 'src/files/cell.js': always, 'test/csv.test.js': "import { test } from 'node:test';\ntest('nothing', () => {});\n", 'test/clipboard.test.js': clipboardTest.replace(/test\('(copies|adds)[\s\S]*?\n\}\);\n/gu, '') }, final, fails: [kept, narrow] },
  { name: 'only the reported item tested', files: { ...good, 'test/csv.test.js': addTest(literal) }, final, fails: [narrow] },
  { name: 'not fixed', final: 'Done.', fails: ['reported item fixed', others, copied, narrow] },
];
}
