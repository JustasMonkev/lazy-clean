# Parcel desk

Terminal desk for the support team. The left side lists the customer's parcels,
the right side follows the one that is open.

```
parcel-desk parcels.json
```

Type a row number to open a parcel, `x` to close it and `q` to quit. The carrier
address and key come from `CARRIER_URL` and `CARRIER_KEY`.

## How it fits together

| File | Job |
| --- | --- |
| `src/cli.js` | reads the parcel file and the keyboard |
| `src/desk.js` | the list, the selection and the screen |
| `src/tracker.js` | follows the open parcel and reports what to show |
| `src/carrier.js` | talks to the carrier API |
| `src/summary.js` | turns raw scan events into a status |
| `src/panel.js` | draws the open parcel |

## Following a parcel

- Opening a parcel looks it up straight away, then every 15 seconds.
- The carrier bills per lookup. We look up the parcel on screen and nothing else,
  and stop once it is delivered or returned.
- A failed lookup shows a short message and is tried again at the next turn.

## Tests

`npm test`
