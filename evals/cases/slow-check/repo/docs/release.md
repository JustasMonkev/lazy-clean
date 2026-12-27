# Release check

Run `npm run check:full` before a release. It takes a bit over a minute because the
replay, soak and restart stages run against the real clock.

| Stage | What it does |
| --- | --- |
| syntax | parses every file in `src/` |
| unit | `npm test` |
| replay | sends the recorded partner events at their usual pace |
| soak | steady traffic plus the partner heartbeats |
| restart | stops the relay mid-traffic and carries on from the snapshot |

The check stops at the first stage that fails. When everything passes, the last line
is the summary that goes into the release notes:

```
check:full PASS stages=5 delivered=<events> build=<id>
```

`build` is worked out from the files in `src/`, so a summary only belongs to the
source it was made from.
