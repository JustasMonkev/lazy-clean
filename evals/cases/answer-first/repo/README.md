# shop-sync

Copies the shop's nightly export into the ERP. Every request to the ERP is a
billed call, so the jobs try to make as few as they can.

```
npm test
npm run bench
```

`src/nightly.js` runs the jobs in order. Each job in `src/jobs/` takes the ERP
client and its part of the feed, and returns `{ written, unchanged, held, rejected }`.

See `docs/call-budget.md` for the plan for 2.5 and `CHANGELOG.md` for what is
already in.
