# Supplier files

Once a week each supplier sends a CSV with the products they deliver. Most of
them save it from a spreadsheet.

| Column | Meaning |
| --- | --- |
| `sku` | Our product code. Always filled in. |
| `name` | Product name. |
| `price` | Price per piece, with a dot for the decimals. |
| `stock` | Pieces on the shelf after the last count. |

The columns can come in any order and extra columns are ignored. A product never
spans more than one line.

## Partial files

Suppliers only fill in what changed. A blank cell means "nothing new here", so
the value we already have stays. This matters most for `stock`: a shelf that was
not counted this week is sent blank, while an empty shelf is sent as `0`.

A product we do not know yet needs at least a name and a price. Its stock starts
at 0 until the first count.

## Mistakes in a file

A line that cannot be read is skipped and reported with its line number. The
other lines are still imported.
