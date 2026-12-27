# timelog

Keep your hours in a text file, one entry per line, and ask questions about it.

```
2026-03-02 09:00-10:30 website  Header layout
2026-03-02 10:45-12:00 billing  Invoice totals
2026-03-02 13:00-13:20 website
```

Each line is a date, a start and end time, a project and an optional note. Blank
lines and lines starting with `#` are ignored.

```
$ timelog report hours.log
website    1.83
billing    1.25
total      3.08
```

Every command and flag is listed in [docs/reference.md](docs/reference.md).

## Working on it

`npm test` runs the tests. Work happens on a branch and lands through a pull
request; CI has to be green before it can merge.
