# stockroom

Looks up what is running low in the stock api and orders more of it.

```sh
STOCK_URL=https://stock.example.internal STOCK_TOKEN=... npm run reorder
```

Add `--dry-run` to only print what would be ordered. The minimum for each item
is in `src/minimums.ts`.

`npm test` runs the tests. They use a fake `fetch`, so no api is needed.

## The stock api

| Call | What it does |
| --- | --- |
| `GET /items/:sku` | One item with the amount on the shelf |
| `GET /items?below=<n>` | All items with fewer than `n` left |
| `POST /orders` | Orders more, returns the order number |

- Errors have a JSON body with a `message`.
- An unknown item is a 404, a bad token a 401.
- `POST /orders` has no duplicate protection: each request that reaches it is a
  new order. The gateway can answer 503 after the order went through, so check
  the orders page before sending one again.
