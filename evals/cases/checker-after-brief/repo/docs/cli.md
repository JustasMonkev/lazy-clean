# Command line

This is the same text that `timesheet --help` prints.

```
Usage: timesheet report <file.csv> [options]

Options:
  --from <date>    Skip entries before this date (YYYY-MM-DD)
  --to <date>      Skip entries after this date (YYYY-MM-DD)
  --help           Show this text
```

## Hours

Times are shown as `7h 30m`. An entry that ends before it starts ran past
midnight and counts towards the day it started on.

Client names come from people typing them, so `northwind`, `Northwind ` and
`Northwind` are the same client. The first spelling in the file is the one shown.
