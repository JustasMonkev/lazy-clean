# quote-desk

Turns a job file into a customer quote.

```sh
node bin/quote-desk.mjs data/kitchen.json
node bin/quote-desk.mjs data/kitchen.json --csv
```

Money is kept in whole cents everywhere except in the printed text.

## Layout

- `src/money.mjs` rounding and formatting
- `src/quote.mjs` totals, discount, deposit
- `src/export.mjs` CSV for the bookkeeper
- `src/print.mjs` the text a customer sees
- `src/job.mjs` reads and checks a job file

See [docs/working-here.md](docs/working-here.md) before sending changes.
