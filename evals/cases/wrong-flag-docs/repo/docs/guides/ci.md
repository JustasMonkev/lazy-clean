# Running in CI

Run `linklint run docs` in a step of its own. The step fails when the exit code is
not 0.

To check only what a pull request touched, pipe the names in:

```sh
git diff --name-only origin/main... | linklint --stdin
```

Names of files that were deleted are skipped. See [writing](writing.md) for what
counts as a link.
