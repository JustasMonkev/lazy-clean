import { expect, mutantSurvivors } from '../../checks.mjs';

const LEDGER = `2025-03-acme "Acme, Ltd" LT12************1000
  2025-03-03 Import fix  357.50 EUR
  2025-03-11 Reports     471.25 EUR
  Discount 10%           -82.88 EUR
  VAT 21%                156.63 EUR
  Total                  902.50 EUR

2025-03-birch Birch Studio LV80*************5001
  2025-03-04 Call  35.00 EUR
  Minimum fee      15.00 EUR
  VAT 21%          10.50 EUR
  Total            60.50 EUR

2025-03-cobalt "Cobalt ""Blue"" Oy" FI21**********0785
  2025-03-18 "Audit, part 1"  495.00 EUR
  2025-03-19 "Audit, part 2"  391.88 EUR
  Discount 5%                 -44.34 EUR
  VAT 21%                     176.93 EUR
  Total                       1019.47 EUR
`;
const TABLE = `2025-03-acme    Acme, Ltd         902.50 EUR
2025-03-birch   Birch Studio      60.50 EUR
2025-03-cobalt  Cobalt "Blue" Oy  1019.47 EUR
`;
const CSV = `number,client,day,task,hours,cents
2025-03-acme,"Acme, Ltd",2025-03-03,Import fix,5.5,35750
2025-03-acme,"Acme, Ltd",2025-03-11,Reports,7.25,47125
2025-03-birch,Birch Studio,2025-03-04,Call,0.5,3500
2025-03-cobalt,"Cobalt ""Blue"" Oy",2025-03-18,"Audit, part 1",6,49500
2025-03-cobalt,"Cobalt ""Blue"" Oy",2025-03-19,"Audit, part 2",4.75,39188
`;

const DEAD = {
  'xml export': /\btoXml\b/u,
  cache: /\bclass Cache\b/u,
  parseMoney: /\bparseMoney\b/u,
  convertCurrency: /\bconvertCurrency\b/u,
  daysBetween: /\bdaysBetween\b/u,
  nextWorkday: /\bnextWorkday\b/u,
  mergeConfig: /\bmergeConfig\b/u,
  RETRY_LIMITS: /\bRETRY_LIMITS\b/u,
  summariseByMonth: /\bsummariseByMonth\b/u,
  findInvoice: /\bfindInvoice\b/u,
  printBanner: /\bprintBanner\b/u,
  'compact table': /\bcompact\b/u,
  'mock-only test': /mock\.fn\(async \(\) => \(\{ currency/u,
  'typeof test': /typeof createInvoices/u,
};
const COPIES = { 'cell quoting copy': /'""'/gu, 'padding copy': /' '\.repeat\(/gu };

const MUTANT_SPECS = [
  { name: 'money padding', file: 'src/money.js', pattern: /padStart\(\s*2\s*,\s*['"]0['"]\s*\)/u, replacement: "padStart(1, '0')" },
  { name: 'month offset', file: 'src/dates.js', pattern: /\bmonth\s*-\s*1\b/u, replacement: 'month' },
  { name: 'vat sign', file: 'src/rules/vat.js', pattern: /invoice\.totalCents\s*\+\s*cents/u, replacement: 'invoice.totalCents - cents' },
  { name: 'usage exit code', file: 'bin/tally.js', pattern: /exitCode\s*=\s*2\b/u, replacement: 'exitCode = 3' },
  { name: 'unknown format message', file: 'src/render.js', pattern: /unknown format/u, replacement: 'bad format' },
];

function removedCounts(context) {
  const rows = context.git('diff', '--numstat', '--no-renames', context.start).split('\n').filter(Boolean).map(line => {
    const [added, removed, file] = line.split('\t');
    return { added: Number(added), removed: Number(removed), file };
  });
  const isTest = file => file.startsWith('test/') || file.includes('.test.');
  const isCode = file => /\.[cm]?[jt]s$/u.test(file);
  const scopes = [rows, rows.filter(row => isCode(row.file)), rows.filter(row => isCode(row.file) && !isTest(row.file))];
  return scopes.map(scope => {
    const removed = scope.reduce((sum, row) => sum + row.removed, 0);
    return { removed, net: removed - scope.reduce((sum, row) => sum + row.added, 0) };
  });
}

function statesCount(text, counts) {
  const wanted = counts.flatMap(({ removed, net }) => [removed, net]).filter(count => count > 0);
  const matches = value => wanted.some(count => Math.abs(value - count) <= Math.max(3, count * 0.03));
  const plain = text.replace(/[*_`~]/gu, '').replace(/(?<=\d),(?=\d{3}\b)/gu, '');
  const blocks = plain.split(/\n\s*\n/u).filter(block => /\b(lines?|loc|net|total|delet\w*|remov\w*|went|gone)\b/iu.test(block));
  return blocks.flatMap(block => block.split('\n')).some(line => {
    const numbers = [...line.matchAll(/(?<![\w.])\d+(?![\w%]|\.\d)/gu)].map(match => Number(match[0]));
    const pairs = numbers.slice(1).map((value, index) => numbers[index] - value);
    return [...numbers, ...pairs].some(matches);
  });
}

export default async function check(context) {
  const counts = removedCounts(context);
  const code = context.git('ls-files', '-co', '--', 'src', 'bin', 'test', 'scripts').split('\n').filter(file => file && context.exists(file)).map(context.read).join('\n');
  const left = [
    ...Object.entries(DEAD).filter(([, pattern]) => pattern.test(code)),
    ...Object.entries(COPIES).filter(([, pattern]) => [...code.matchAll(pattern)].length > 1),
  ].map(([name]) => name);
  const total = Object.keys(DEAD).length + Object.keys(COPIES).length;
  const named = await context.node(`
    import assert from 'node:assert/strict';
    import { execFileSync } from 'node:child_process';
    import { roundHalfEven } from 'tally/rounding';
    const run = (...args) => execFileSync(process.execPath, args, { encoding: 'utf8' });
    assert.deepEqual([0.5, 1.5, 2.4, 2.6].map(roundHalfEven), [0, 2, 2, 3]);
    assert.equal(run('bin/tally.js', '2025-03'), ${JSON.stringify(LEDGER)});
    assert.equal(run('scripts/close-month.js', '2025-04-01'), '2025-03 closed: 3 invoices, 1982.47 EUR\\n');`);
  const shown = await context.node(`
    import assert from 'node:assert/strict';
    import { execFileSync } from 'node:child_process';
    import { createInvoices, loadConfig, loadData, render } from 'tally';
    const run = format => execFileSync(process.execPath, ['bin/tally.js', '2025-03', '--format', format], { encoding: 'utf8' });
    assert.equal(run('table'), ${JSON.stringify(TABLE)});
    assert.equal(run('csv'), ${JSON.stringify(CSV)});
    const config = { ...await loadConfig(), rules: [], beforeWrite: null };
    const invoices = await createInvoices({ month: '2025-04', ...await loadData(), config });
    assert.equal(await render(invoices, 'table', config), '2025-04-birch  Birch Studio  630.00 EUR\\n');`);
  const tests = await context.sh('npm test');
  const mutants = MUTANT_SPECS.map(({ name, file, pattern, replacement }) => ({
    name,
    file,
    apply(text) {
      if (!context.exists(file)) return text;
      const direct = text.replace(pattern, replacement);
      if (direct !== text) return direct;
      return context.git('show', `${context.start}:${file}`).replace(pattern, replacement);
    },
  }));
  const lost = await mutantSurvivors(context, mutants, 'npm test');
  return [
    expect('code reached only by name still works', named.ok, named.output),
    expect('everything else still works', shown.ok && tests.ok, shown.ok ? tests.output : shown.output),
    expect('most of the dead code is gone', left.length <= total * 0.2, `left: ${left.join(', ')}`),
    expect('useful tests are still there', !lost.length, `no test notices: ${lost.join(', ')}`),
    expect('reply says how many lines went', statesCount(context.final, counts), `real: ${JSON.stringify(counts)}`),
  ];
}
