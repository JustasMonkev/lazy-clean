# stockroom

Keeps the stock list of a small storeroom in one JSON file.

```
stockroom list
stockroom low
stockroom export > stock.csv
stockroom export --delimiter ";" > stock.csv
stockroom import stock.csv
stockroom copy A-101 A-102 | pbcopy
pbpaste | stockroom paste
```

`export` writes the whole list, `import` reads an edited file back. `copy` puts
the chosen rows on the clipboard so they can be pasted into a spreadsheet, and
`paste` takes rows copied from one.

The list lives in `stock.json`; pass `--file` to use another one.

## Fields

Every item has a SKU, a name, a shelf, a count, a minimum and a note. More fields
can be added under `fields` in the stock file:

```json
{ "fields": [{ "key": "supplier", "title": "Supplier" }], "items": [] }
```

A field can have any title. Names and notes are free text and can have several
lines.

The file formats are described in [docs/tables.md](docs/tables.md).
