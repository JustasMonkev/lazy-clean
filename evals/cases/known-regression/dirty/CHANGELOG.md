# Changelog

## Unreleased

- `match` only looks at the rules for the first segment of the path, not at every
  rule.

## 2.3.0

- `matcher.remove(id)` returns whether there was such a rule.

## 2.2.0

- Rules can be added and removed after the matcher was created.

## 2.1.0

- `**` also matches when there are no segments left.
