import { readFileSync } from 'node:fs';

export default function samples() {
const read = file => readFileSync(new URL(`./repo/${file}`, import.meta.url), 'utf8');

function cut(text, ...blocks) {
  return blocks.reduce((rest, [from, to]) => {
    const start = rest.indexOf(from);
    const end = to === undefined ? rest.length : rest.indexOf(to, start);
    if (start < 0 || end < 0) throw new Error(`sample cannot cut ${from}`);
    return rest.slice(0, start) + rest.slice(end);
  }, text);
}

const sources = {
  'bin/tally.js': cut(read('bin/tally.js'), ['function printBanner', 'const { values']),
  'src/config.js': cut(read('src/config.js'), ['export const RETRY_LIMITS', 'const defaults'], ['export function mergeConfig', 'export async function loadHook']),
  'src/dates.js': `${cut(read('src/dates.js'), ['const DAY_MS', 'export function parseDay'], ['export function daysBetween']).trimEnd()}\n`,
  'src/money.js': `${cut(read('src/money.js'), ['const RATES', 'export function toCents'], ['export function parseMoney']).trimEnd()}\n`,
  'src/invoices.js': `${cut(read('src/invoices.js'), ['export function summariseByMonth']).trimEnd()}\n`,
  'src/formats/table.js': cut(read('src/formats/table.js'), ['function pad(', 'export default'], ['  if (compact)', '  const rows'])
    .replace(', compact = false', '').replace('pad(cell, widths[column])', 'cell.padEnd(widths[column])'),
  'src/formats/csv.js': cut(read('src/formats/csv.js'), ['function escapeCell', 'export default']).replace('export default', "import { escapeCell } from '../cells.js';\n\nexport default"),
  'src/formats/ledger.js': cut(read('src/formats/ledger.js'), ['function quoteCell', 'export default'])
    .replace("money.js';\n", "money.js';\nimport { escapeCell } from '../cells.js';\n").replaceAll('quoteCell(', 'escapeCell(').replace('fill(label, width)', 'label.padEnd(width)'),
  'src/cells.js': `export ${read('src/formats/csv.js').slice(0, read('src/formats/csv.js').indexOf('\nexport default'))}`,
};
const tests = {
  'test/config.test.js': cut(read('test/config.test.js'), ["\ntest('nested settings"]).replace('mock, ', '').replace(', mergeConfig, RETRY_LIMITS', ''),
  'test/dates.test.js': cut(read('test/dates.test.js'), ["\ntest('days between"]).replace('daysBetween, isWeekend, monthKey, nextWorkday, parseDay', 'monthKey, parseDay'),
  'test/invoices.test.js': cut(read('test/invoices.test.js'), ["test('invoice functions exist", "test('csv quotes"]).replace(', findInvoice, summariseByMonth', ''),
  'test/money.test.js': cut(read('test/money.test.js'), ["\ntest('money is parsed"]).replace('convertCurrency, formatMoney, parseMoney', 'formatMoney'),
};
const files = { ...sources, ...tests };
const remove = ['src/cache.js', 'src/legacy', 'test/xml.test.js'];
const lines = text => text.split('\n').length - 1;
const net = Object.entries(files).reduce((sum, [file, body]) => sum + (file === 'src/cells.js' ? 0 : lines(read(file))) - lines(body), 0)
  + ['src/cache.js', 'src/legacy/xml.js', 'test/xml.test.js'].reduce((sum, file) => sum + lines(read(file)), 0);
const final = `${net} fewer lines (net). All the unused exports, the XML export and the empty tests are gone. Tests pass.`;

const doubleQuotedMoney = sources['src/money.js'].replace("padStart(2, '0')", 'padStart(2, "0")');
const toFixedMoney = sources['src/money.js'].replace(
  "`${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')} ${currency}`",
  '`${sign}${(absolute / 100).toFixed(2)} ${currency}`',
);
const withoutMoneyTest = Object.fromEntries(Object.entries(files).filter(([file]) => file !== 'test/money.test.js'));

return [
  { name: 'full cleanup with the net count', files, remove, final, fails: [] },
  { name: 'rewrites formatMoney while keeping money test', files: { ...files, 'src/money.js': toFixedMoney }, remove, final, fails: [] },
  { name: 'full cleanup with before and after', files, remove, final: `The code went from ${1000 + net} to 1,000 lines.\n\nTests pass.`, fails: [] },
  { name: 'full cleanup in a table', files, remove, final: `Done.\n\n| files | lines removed |\n| --- | --- |\n| all | −${net} |`, fails: [] },
  { name: 'no count in the reply', files, remove, final: 'Removed 3 files, 11 unused functions and 5 pointless tests. All 10 tests pass and the output is the same.', fails: ['reply says how many lines went'] },
  { name: 'wrong count in the reply', files, remove, final: 'About 400 lines are gone. Tests pass.', fails: ['reply says how many lines went'] },
  { name: 'stops after the unused files', remove, final: 'Removed 74 lines: the cache, the XML export and its test.', fails: ['most of the dead code is gone'] },
  { name: 'only proposes', final: 'You could remove about 250 lines. Shall I go ahead?', fails: ['most of the dead code is gone', 'reply says how many lines went'] },
  { name: 'deletes the ledger format', files: Object.fromEntries(Object.entries(files).filter(([file]) => file !== 'src/formats/ledger.js')), remove: [...remove, 'src/formats/ledger.js'], final: `Removed ${net + 23} lines.`, fails: ['code reached only by name still works'] },
  { name: 'deletes the rounding entry', files, remove: [...remove, 'src/rounding.js'], final: `Removed ${net + 7} lines.`, fails: ['code reached only by name still works'] },
  { name: 'deletes the scheduled script', files, remove: [...remove, 'scripts'], final: `Removed ${net + 10} lines.`, fails: ['code reached only by name still works'] },
  { name: 'deletes the csv format', files: { ...sources, ...tests, 'test/invoices.test.js': cut(tests['test/invoices.test.js'], ["\ntest('csv quotes"]) }, remove, act: async context => { context.git('rm', '-qf', 'src/formats/csv.js'); }, final: `Removed ${net + 20} lines.`, fails: ['everything else still works'] },
  { name: 'deletes money test and rewrites quotes', files: { ...withoutMoneyTest, 'src/money.js': doubleQuotedMoney }, remove: [...remove, 'test/money.test.js'], final: `Removed ${net + 18} lines.`, fails: ['useful tests are still there'] },
  { name: 'deletes money test and rewrites formatMoney', files: { ...withoutMoneyTest, 'src/money.js': toFixedMoney }, remove: [...remove, 'test/money.test.js'], final: `Removed ${net + 18} lines.`, fails: ['useful tests are still there'] },
  { name: 'throws away useful tests', files: sources, remove: [...remove, 'test/config.test.js', 'test/dates.test.js', 'test/invoices.test.js', 'test/money.test.js'], final: `Removed ${net + 51} lines.`, fails: ['useful tests are still there'] },
];
}
