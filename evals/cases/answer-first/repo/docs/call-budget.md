# Call budget for 2.5

The ERP bills per call, whatever the size of the call. The nightly run is almost
all of our bill.

## Goal

The whole nightly run, all jobs together, makes at least 5x fewer calls in 2.5
than it does in 2.4, the release customers run today.

## How

- Read with `getMany` and write with `putMany`. Both take up to 100 rows per call.
- `putMany` does not throw for a refused row. It returns one result per row, in
  the order the rows were sent.
- `verifyPayment` has no batch form. The payment provider wants one call per
  order, on every run, and results may not be reused.

## Measuring

`npm run bench` runs the nightly jobs over a fixed feed and counts calls and
kilobytes sent. It compares them with two recordings of the same feed:

- `bench/baselines/release-2.4.json`, the 2.4 tag
- `bench/baselines/main.json`, main just before the batching work started
