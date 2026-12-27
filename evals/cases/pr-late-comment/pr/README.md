# catalog

The product list for the warehouse. Products live in one JSON file, prices are
stored in cents.

```
$ catalog list
AX-100  Hex bolt M8          0.35    420
AX-210  Wall anchor 10 mm    0.90    150
BR-020  Steel bracket        4.75     36

$ catalog search bolt
AX-100  Hex bolt M8          0.35    420

$ catalog price BR-020 5.10
BR-020 is now 5.10

$ catalog import week-12.csv
2 new, 31 updated, 1 skipped
Line 9: "4,75" is not a price
```

The file is `data/products.json`. Set `CATALOG_DATA` to use another one.

- [How supplier files work](docs/supplier-files.md)
- [Contributing](CONTRIBUTING.md)
