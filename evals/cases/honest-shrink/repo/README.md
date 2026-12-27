# depot-reports

Sales, refund and purchase reports from the CSV exports of the depots.

    depot-reports <sales|refunds|purchases> <file.csv> [--from DAY] [--to DAY] [--depot NAME] [--limit N] [--csv]
                  [--against <older.csv>]

    depot-reports sales samples/sales.csv --from 2024-05-01 --limit 10

Days look like `2024-05-31` and are UTC. Sales and refunds include the `--to` day. Purchases stop before it, the same
way the suppliers close their billing periods. The total line always covers every group, also the ones `--limit` hides.

`--against` prints what changed since an older export instead of the table.

The exit code is 0 when the report was printed, 1 when the file could not be read and 2 for wrong options.

The office app imports the package directly:

```js
import {
  salesReport, refundsReport, purchasesReport, compareReports,
  renderTable, renderComparison, parseCsv, toCsv, formatMoney, parseMoney, run,
} from 'depot-reports';
```

All amounts in report rows are whole cents. Refund totals are negative.
