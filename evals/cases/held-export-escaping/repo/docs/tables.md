# Tables

Rows leave and enter stockroom as text tables.

| | CSV file | Clipboard |
| --- | --- | --- |
| Commands | `export`, `import` | `copy`, `paste` |
| Between cells | `,` or the `--delimiter` | tab |
| Between rows | CRLF | LF |
| Headings | always | on request, `--headings` |

## Cells

- A cell can be wrapped in double quotes. Between the quotes everything belongs to
  the cell, also delimiters and line breaks, and `""` stands for one `"`.
- Spaces around a cell without quotes are not part of the cell. Most spreadsheets
  drop them and so does `import`.
- LF, CRLF and a lone CR all end a row.
- Ordinary cells are written without quotes, so that two exports are easy to
  compare in a diff.
- A field that is not filled in is an empty cell.

## Round trip

A table holds the same text as the stock list, character for character. Purchasing
edits the file in a spreadsheet and imports it again, and the label printer looks
items up by the exact name. The same goes for headings, because `import` finds the
columns by their title, and for rows that travel over the clipboard.
