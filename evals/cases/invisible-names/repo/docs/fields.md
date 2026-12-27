# Fields

## Name

The name people see next to every message, so it is free text: any language,
emoji and symbols are welcome. We store what the person typed, apart from spaces
at the start and end.

- Required. A name has to show something on the page.
- At most 60 characters, counted as a reader would count them: an accent or a
  joiner is part of the character it belongs to, not a character of its own.
- The same rules apply on every route that can set a name.

| Code | When |
| --- | --- |
| `name_required` | missing or empty |
| `name_too_long` | more than 60 characters |

## Email

Lower-cased and unique. Codes: `email_invalid`, `email_taken`.

## CSV import

Good rows are saved even when other rows fail. The answer lists the failed rows:

```json
{ "added": 12, "failed": [{ "line": 4, "error": "name_required" }] }
```

A header without `email` and `name` is refused with `header_invalid`.
