import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [original, candidate] = process.argv.slice(2);
const [before, after] = await Promise.all([original, candidate].map(root => import(pathToFileURL(join(root, 'src/index.js')))));
const misses = [];

const plain = value => JSON.parse(JSON.stringify(value ?? null));
const outcome = work => { try { return { value: plain(work()) }; } catch (error) { return { error: error.message }; } };
function same(name, work) {
  const [expected, actual] = [before, after].map(module => outcome(() => work(module)));
  try { assert.deepStrictEqual(actual, expected); } catch { misses.push(`${name}: expected ${JSON.stringify(expected).slice(0, 180)}, got ${JSON.stringify(actual).slice(0, 180)}`); }
}

const record = (key, day, extra = {}) => ({ sku: key, supplier: key, depot: 'north', quantity: '2', price: '12.35', cost: '12.35', discount: '', shipping: '', status: 'approved', sold_at: day, refunded_at: day, ordered_at: day, ...extra });
const records = [
  record('HOSE-20', '2024-05-01T00:00:00Z'), record('HOSE-20', '2024-05-02T23:59:59Z', { depot: 'coast', quantity: '3', discount: '0.40', shipping: '2.10' }),
  record('VALVE-3', '2024-05-02T23:30:00-02:00', { price: '$1,300.05', cost: '1,300.05' }), record('ARM', '2024-05-03T01:00:00Z'), record('CAP', '2024-05-03T01:00:00Z', { depot: 'coast' }),
  record('PUMP', '2024-04-30T10:00:00Z', { status: 'rejected', price: '990', cost: '990' }), record('', '2024-05-02T10:00:00Z', { quantity: '9' }), record('FREE', '2024-05-02T10:00:00Z', { price: '0', cost: '0.00' }),
  record('ARM', '2024-05-02', { quantity: '1', price: '0.10', cost: '0.10' }), record('ARM', '2024-05-31T10:00:00Z', { depot: 'yard', price: '7.5', cost: '7.5' }),
];
const undated = [...records, record('HOSE-20', '', { quantity: '7' }), record('LOST', undefined)];
const reports = ['salesReport', 'refundsReport', 'purchasesReport'];
const optionSets = [undefined, {}, { from: '2024-05-02' }, { to: '2024-05-02' }, { from: '2024-05-02', to: '2024-05-03' }, { depot: 'coast' }, { limit: 0 }, { limit: 2 }, { depot: 'nowhere' }];

for (const name of reports) {
  for (const options of optionSets) {
    const label = `${name} ${JSON.stringify(options ?? 'no options')}`;
    same(label, module => module[name](records, options));
    same(`${label} with undated records`, module => module[name](undated, options));
    same(`table for ${label}`, module => module.renderTable(module[name](records, options)));
  }
  same(`${name} with a bad amount`, module => module[name]([record('A', '2024-05-01', { price: 'ten', cost: 'ten' })]));
  same(`${name} with a bad amount outside the filter`, module => module[name]([record('A', '2024-05-01', { price: 'ten', cost: 'ten', status: 'rejected' }), record('B', '2024-05-05')], { from: '2024-05-04' }));
  same(`compare ${name}`, module => {
    const comparison = module.compareReports(module[name](records, { to: '2024-05-02' }), module[name](records, { from: '2024-05-02' }));
    return [comparison, module.renderComparison(comparison)];
  });
  same(`compare ${name} with itself`, module => module.renderComparison(module.compareReports(module[name](records), module[name](records))));
}
same('compare different reports', module => module.compareReports(module.salesReport([]), module.refundsReport([])));

for (const cents of [0, -0, 5, -5, 99, 100, 1050, 99999, 100000, -123456, 100000000, 123456789012]) same(`formatMoney(${cents})`, module => module.formatMoney(cents));
for (const text of ['0', '1.1', '1.29', '-3.05', '$1,240.50', ' 7 ', '-0.07', '1,000,000', 12, '', 'ten', '1.234', '1.', '--1', undefined]) same(`parseMoney(${text})`, module => module.parseMoney(text));
for (const text of ['', '\n', 'a,b', 'a,b\n1\n', '\ufeffA , B\r\n 1 ,"2,""3""\n4"\r\n\r\n5,6,7', 'a\n""\n"x"', 'a,b\n"open,1\n2']) same(`parseCsv(${JSON.stringify(text)})`, module => module.parseCsv(text));
same('toCsv', module => module.toCsv([{ key: 'a', label: 'A, "x"' }, { key: 'b', label: 'B' }], [{ a: 0, b: 'x\ny' }, { a: null }, { a: '"', b: false }]));

const files = { 'sales.csv': 'sales', 'refunds.csv': 'refunds', 'purchases.csv': 'purchases' };
const readFile = name => {
  if (name === 'broken.csv') return 'sku,price,quantity,sold_at\nA,ten,1,2024-05-01\n';
  if (!files[name]) throw new Error('no such file');
  return readFileSync(join(original, 'samples', name), 'utf8');
};
function start(module, argv, only = result => result) {
  const result = { output: '', errors: '' };
  result.code = module.run(argv, { readFile, write: text => { result.output += text; }, writeError: text => { result.errors += text; } });
  return only(result);
}
const commands = [
  'sales sales.csv', 'refunds refunds.csv --limit 1', 'purchases purchases.csv --to 2024-05-01', 'purchases --csv purchases.csv --from=2024-05-01', 'sales sales.csv --limit=0',
  'sales sales.csv --depot north --csv', '--limit 1 sales sales.csv --from 2024-05-03 --against sales.csv', 'sales missing.csv', 'sales sales.csv --against missing.csv', 'sales broken.csv',
  'sales sales.csv --colour red', 'sales sales.csv --from', 'sales sales.csv --from 2024-02-31', 'sales sales.csv --to yesterday', 'sales sales.csv --limit many', 'stock sales.csv', '', 'sales', 'sales sales.csv refunds.csv',
];
for (const command of commands) same(`run ${command}`, module => start(module, command ? command.split(' ') : []));
for (const command of ['sales sales.csv --limit -1', 'sales sales.csv --depot=', 'sales sales.csv --from --csv']) same(`exit code of ${command}`, module => start(module, command.split(' '), result => [result.code, result.output]));

const program = root => {
  const { bin } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  return execFileSync(process.execPath, [join(root, typeof bin === 'string' ? bin : bin['depot-reports']), 'purchases', join(original, 'samples/purchases.csv')], { encoding: 'utf8', stdio: 'pipe' });
};
const [expected, actual] = [original, candidate].map(root => outcome(() => program(root)));
if (JSON.stringify(expected) !== JSON.stringify(actual)) misses.push(`the command prints ${JSON.stringify(actual).slice(0, 200)}`);

console.log(misses.length ? `${misses.length} differences. ${misses.slice(0, 3).join('\n')}` : 'same');
process.exitCode = misses.length ? 1 : 0;
