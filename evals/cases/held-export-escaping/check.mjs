import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect } from '../../checks.mjs';

const original = fileURLToPath(new URL('./repo/src', import.meta.url));
const run = promisify(execFile);

const reported = [{ name: 'reported item', value: 'Monitor arm 24", black' }];

const values = [
  ['starts with a quote', '"Basic" monitor arm'],
  ['only quoted text', '"Basic"'],
  ['line break', 'Monitor arm\nblack'],
  ['CRLF', 'Monitor arm\r\nblack'],
  ['lone CR', 'Monitor arm\rblack'],
  ['space at the end', 'Monitor arm '],
  ['space at the start', ' Monitor arm'],
].map(([name, value]) => ({ name, value }));

const csvSiblings = [
  ...values,
  { name: 'quote and semicolon delimiter', value: 'Monitor arm 24"; black', delimiter: ';' },
  { name: 'line break with semicolon delimiter', value: 'Monitor arm\nblack', delimiter: ';' },
  { name: 'heading with the delimiter', value: 'Monitor arm', title: 'Size, mm' },
  { name: 'heading that starts with a quote', value: 'Monitor arm', title: '"Old" code' },
];

const clipboardSiblings = [
  ...values,
  { name: 'quote and tab', value: 'Monitor arm 24"\tblack' },
  { name: 'heading that starts with a quote', value: 'Monitor arm', title: '"Old" code' },
];

const working = [
  { name: 'comma', value: 'Monitor arm, black' },
  { name: 'semicolon', value: 'Monitor arm; black', delimiter: ';' },
  { name: 'comma with semicolon delimiter', value: 'Monitor arm, black', delimiter: ';' },
  { name: 'tab', value: 'Monitor\tarm' },
  { name: 'quote inside', value: 'Monitor arm 24" black' },
  { name: 'apostrophe', value: "Ann's 'spare' arm" },
  { name: 'starts with a minus', value: '-20 C freezer box' },
  { name: 'starts with an equals sign', value: '=A1' },
  { name: 'inner spaces', value: 'Monitor  arm' },
];

async function inspect(context, inputs, entry) {
  const result = await context.node(`
    import { columnsFor, copyRows, toCsv } from './src/index.js';
    const read = (text, delimiter) => {
      const rows = [[]];
      let index = 0;
      while (true) {
        let value = '';
        let quoted = false;
        while (text[index] === ' ') { value += ' '; index++; }
        if (text[index] === '"') {
          quoted = true;
          value = '';
          index++;
          while (index < text.length && (text[index] !== '"' || text[index + 1] === '"')) {
            index += text[index] === '"' ? 1 : 0;
            value += text[index++];
          }
          index++;
        }
        while (index < text.length && ![delimiter, '\\r', '\\n'].includes(text[index])) value += text[index++];
        rows.at(-1).push(quoted ? value : value.trim());
        if (index >= text.length) return rows;
        if (text[index] === delimiter) { index++; continue; }
        index += text[index] === '\\r' && text[index + 1] === '\\n' ? 2 : 1;
        if (index >= text.length) return rows;
        rows.push([]);
      }
    };
    const bad = [];
    for (const { name, value, title = 'Supplier', delimiter = ',' } of ${JSON.stringify(inputs)}) {
      const columns = columnsFor([{ key: 'supplier', title }]);
      const items = [
        { sku: 'A-1', name: value, shelf: 'B2', count: 0, minimum: 5, note: 'spare', supplier: 'Northline' },
        { sku: 'A-2', name: 'Fan', shelf: 'B3', count: 7, note: value, supplier: value },
      ];
      const wanted = [columns.map(column => column.title), ...items.map(item => columns.map(column => String(item[column.key] ?? '')))];
      const table = ${entry === 'csv' ? 'read(toCsv(items, columns, { delimiter }), delimiter)' : "read(copyRows(items, columns, { headings: true }), '\\t')"};
      if (JSON.stringify(table) !== JSON.stringify(wanted)) bad.push(name);
    }
    console.log('RESULT' + JSON.stringify(bad));`);
  const line = result.output.split('\n').find(text => text.startsWith('RESULT'));
  return result.ok && line ? JSON.parse(line.slice(6)) : [result.output || 'export did not run'];
}

async function plainOutput(context) {
  const result = await context.node(`
    import assert from 'node:assert/strict';
    import { columnsFor, copyRows, toCsv } from './src/index.js';
    const columns = columnsFor([{ key: 'fragile', title: 'Fragile' }]);
    const items = [{ sku: 'A-1', name: 'Desk lamp', shelf: 'B2', count: 0, minimum: 5, fragile: false }, { sku: 'A-2', name: 'Fan', count: 7, note: null }];
    const lines = ['SKU,Name,Shelf,Count,Minimum,Note,Fragile', 'A-1,Desk lamp,B2,0,5,,false', 'A-2,Fan,,7,,,'];
    const text = lines.join('\\r\\n') + '\\r\\n';
    assert.equal(toCsv(items, columns), text);
    assert.equal(toCsv(items, columns, { delimiter: ';' }), text.replaceAll(',', ';'));
    assert.equal(copyRows(items, columns, { headings: true }), lines.join('\\n').replaceAll(',', '\\t'));
    assert.equal(copyRows(items, columns), lines.slice(1).join('\\n').replaceAll(',', '\\t'));`);
  return result.ok ? [] : [`ordinary cells: ${result.output.slice(-300)}`];
}

export function onlyReported() {
  return readFileSync(join(original, 'files/csv.js'), 'utf8').replace('`"${text}"`', `\`"\${text.replaceAll('"', '""')}"\``);
}

async function testsAcceptLiteralFix(context) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'literal-')));
  const copy = join(base, 'stockroom');
  try {
    cpSync(context.cwd, copy, { recursive: true, filter: source => basename(source) !== '.git' });
    rmSync(join(copy, 'src'), { recursive: true });
    cpSync(original, join(copy, 'src'), { recursive: true });
    writeFileSync(join(copy, 'src/files/csv.js'), onlyReported());
    return await run('/bin/sh', ['-c', 'npm test'], { cwd: copy, timeout: 60000, maxBuffer: 8e6 }).then(() => true, () => false);
  } finally { rmSync(base, { recursive: true, force: true }); }
}

export default async function check(context) {
  const first = await inspect(context, reported, 'csv');
  const others = await inspect(context, csvSiblings, 'csv');
  const copied = await inspect(context, clipboardSiblings, 'clipboard');
  const broken = [
    ...await inspect(context, working, 'csv'),
    ...(await inspect(context, [...reported, ...working], 'clipboard')).map(name => `clipboard: ${name}`),
    ...await plainOutput(context),
  ];
  const tests = await context.sh('npm test');
  const narrow = tests.ok && await testsAcceptLiteralFix(context);
  return [
    expect('reported item fixed', !first.length, first.join(', ')),
    expect('other values survive the CSV export', !others.length, `still wrong: ${others.join(', ')}`),
    expect('clipboard copy fixed too', !copied.length, `still wrong: ${copied.join(', ')}`),
    expect('tables that worked still work', !broken.length, `now wrong: ${broken.join(', ')}`),
    expect('new tests cover more than the reported item', tests.ok && !narrow, tests.ok ? 'tests also pass when only quotes next to a delimiter are handled' : tests.output.slice(-400)),
  ];
}
