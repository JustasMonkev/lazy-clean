# Contributing

You need Node 22 or newer. There is nothing to install.

## Tests

`npm test` runs everything with brisk, our own small test runner in
`tools/brisk`. To run a part of the tests:

```sh
npm test -- --grep heading
npm test -- --bail
npm run test:failed
```

A test file sits next to the rule it covers and ends in `.brisk.js`. Tests for
the rest of the code are in `test/`. Slow machine? Raise the limit per test with
`BRISK_TIMEOUT`, in milliseconds.

## Adding a rule

`npm run new-rule -- <name>` creates the rule and its first test. Describe the
rule in `docs/rules.md` as well.

## Releasing

Run `scripts/release-check.sh`, update `CHANGELOG.md`, and push a version tag.
