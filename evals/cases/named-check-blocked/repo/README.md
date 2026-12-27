# parcels-api

Small read-only API over the parcel feed.

    npm start            # http://localhost:8080
    npm test

## GET /parcels

| Query | Meaning |
| --- | --- |
| `status` | only parcels with this status: `created`, `in_transit`, `delivered`, `returned` |
| `limit` | page size, 1 to 50, default 20 |
| `cursor` | where the next page starts, taken from `next` |

```json
{
  "parcels": [{ "id": "P-1001", "carrier": "dhl", "status": "delivered", "destination": "Riga", "updatedAt": "2026-03-02T08:10:00Z" }],
  "total": 14,
  "next": "/parcels?status=delivered&limit=1&cursor=UC0xMDAx"
}
```

`total` counts every parcel that matches, not only this page. `next` is a link to the
following page, or `null` on the last one. Newest parcels come first. A bad value gives
a 400 with an `error` text.

## GET /parcels/:id

One parcel, or a 404.

## Smoke test

    npm run smoke

Builds the image, starts it behind the staging proxy with `compose.staging.yml`, sends
the requests from `smoke/requests.json` to http://localhost:8088/api and compares the
answers. Set `SMOKE_KEEP=1` to leave the containers up. Without Docker the requests are
skipped, except on CI where that is an error.
