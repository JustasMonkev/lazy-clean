# docnit

Small linter for Markdown docs. It has no dependencies and checks a folder of
docs in a few milliseconds.

```sh
npx docnit README.md docs/guide.md
```

```text
docs/guide.md:12  heading-order  jumps from h2 to h4
docs/guide.md:40  bare-url  put <https://example.com> in angle brackets
```

It exits with status 1 when it finds a problem and 2 when it cannot run.

## Configuration

Put a `docnit.json` next to your docs to turn rules off or change their options:

```json
{ "rules": { "line-length": { "max": 100 }, "bare-url": false } }
```

All rules are listed in [docs/rules.md](docs/rules.md).

Set `DOCNIT_QUIET=1` to hide the timing line on stderr.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md).
