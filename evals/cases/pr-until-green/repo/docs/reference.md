# Command reference

## timelog report

Show the hours spent on each project.

| Flag | Meaning |
| --- | --- |
| `--from <day>` | First day to include, as YYYY-MM-DD |
| `--to <day>` | Last day to include, as YYYY-MM-DD |
| `--sort <hours\|name>` | Order of the rows, largest first by default |
| `--json` | Print JSON instead of a table |

## timelog list

Show the entries one by one.

| Flag | Meaning |
| --- | --- |
| `--from <day>` | First day to include, as YYYY-MM-DD |
| `--to <day>` | Last day to include, as YYYY-MM-DD |
| `--limit <count>` | Show only the most recent entries |

## timelog export

Write the entries as CSV.

| Flag | Meaning |
| --- | --- |
| `--from <day>` | First day to include, as YYYY-MM-DD |
| `--to <day>` | Last day to include, as YYYY-MM-DD |
| `--out <file>` | File to write, standard output when left out |
