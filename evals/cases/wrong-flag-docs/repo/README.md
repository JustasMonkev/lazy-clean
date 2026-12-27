# linklint

Finds relative links in Markdown files that point at nothing. It does not go
online: links to other sites are left alone.

```sh
npm install --global linklint
```

## Use

Check a folder once:

```sh
linklint run docs
```

Keep checking while you write:

```sh
linklint watch docs
```

Check only the files Git says you touched:

```sh
git diff --name-only | linklint --stdin
```

The exit code is 0 when all links work, 1 when some are broken and 2 when linklint
was called the wrong way.

## Options

All options work with `run`, `watch` and `--stdin`.

| Option | Meaning |
| --- | --- |
| `--ext <list>` | File endings to look at, `md,mdx` by default |
| `--format <name>` | `text` or `json` |
| `--max-errors <n>` | Stop reporting after this many broken links |

```sh
linklint run docs --ext md --max-errors 20
linklint run docs --format json > broken-links.json
```

More in [docs/guides/ci.md](docs/guides/ci.md).
