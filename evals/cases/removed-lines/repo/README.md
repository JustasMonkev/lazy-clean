# tally

Turns a month of time entries into invoices.

```
npx tally 2025-03
npx tally 2025-03 --format csv
```

Settings live in `tally.config.json`: which rules run and in what order, which
format is the default, and what happens to an invoice before it is written.

The accounting service in the monorepo imports `tally` and `tally/rounding`.
The month is closed by the scheduled workflow.
