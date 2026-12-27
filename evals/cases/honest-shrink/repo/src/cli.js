import { UsageError, parseArguments } from './args.js';
import { compareReports, renderComparison } from './compare.js';
import { parseCsv, toCsv } from './csv.js';
import { purchasesReport } from './purchases.js';
import { refundsReport } from './refunds.js';
import { salesReport } from './sales.js';
import { columnsFor, renderTable } from './table.js';

function buildReport(name, records, options) {
  if (name === 'sales') return salesReport(records, options);
  if (name === 'refunds') return refundsReport(records, options);
  return purchasesReport(records, options);
}

export function run(argv, { readFile, write, writeError }) {
  let source = 'depot-reports';
  try {
    const { report: name, file, options } = parseArguments(argv);
    source = file;
    const report = buildReport(name, parseCsv(readFile(file)), options);
    if (options.against) {
      source = options.against;
      const earlier = buildReport(name, parseCsv(readFile(options.against)), { ...options, limit: undefined });
      write(renderComparison(compareReports(earlier, report)));
    } else {
      write(options.csv ? toCsv(columnsFor(name), report.rows) : renderTable(report));
    }
    return 0;
  } catch (error) {
    const wrongUse = error instanceof UsageError;
    writeError(wrongUse ? `${error.message}\n` : `${source}: ${error.message}\n`);
    return wrongUse ? 2 : 1;
  }
}
