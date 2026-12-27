# timesheet

Turns the weekly CSV export from the time tracker into a report you can paste
into an email.

```sh
npm run report -- data/week-10.csv
```

All options are in [docs/cli.md](docs/cli.md).

## Layout

- `src/entries.ts` reads the CSV export
- `src/report.ts` adds the hours up
- `src/render.ts` turns a report into text
- `src/options.ts` reads the command line, and holds the help text
- `src/cli.ts` ties them together

There are no dependencies. Node runs the TypeScript files directly, so only
type syntax that can be stripped is allowed (no enums, no parameter properties).
`npm run typecheck` checks the syntax and that every import exists.
