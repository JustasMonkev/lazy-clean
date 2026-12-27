# ledger-export

Asks the ledger for a monthly export, waits until it is built and saves the file.

```
LEDGER_URL=https://ledger.example LEDGER_TOKEN=... ledger-export 2025-03 --out march.csv
```

Exit codes: `0` saved, `1` the export failed or never got ready, `2` wrong usage.

## How it works

1. `src/client.js` starts the export and reads its state.
2. `src/waitForExport.js` asks for the state until the file is ready. It asks
   straight away, then waits half a second, one second, two seconds and so on,
   never more than eight seconds. After eight tries it gives up. When the ledger
   says the export failed it stops at once.
3. `src/saveExport.js` writes the file next to its final name and renames it, so
   a broken download never replaces a good file.

## Working on it

`npm test` runs everything. The suite shares one small CI box with the nightly
exports, so tests must not wait on the real clock or measure how long something
took. No dependencies.
