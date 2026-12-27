# State

## Tab settings

| Setting | New tab | Meaning |
| --- | --- | --- |
| `title` | file name | text on the tab, an empty title shows only the tab number |
| `level` | `'info'` | lowest level that is shown |
| `filter` | `''` | text a line must contain |
| `wrap` | `true` | break long lines |
| `follow` | `true` | jump to new lines as they arrive |
| `context` | `3` | lines shown around each match, 0 shows only the matches |
| `line` | `null` | first visible line, counted from 0, `null` is the end of the log |
| `limit` | `5000` | lines kept in memory, `null` keeps the whole log |

## Window

The sidebar is 28 columns wide until it is resized. A width of 0 hides it.

## Saved desks

A desk is saved when the viewer quits and loaded when it starts. The user should
not be able to tell that there was a restart: the same tabs in the same order, the
same tab in front, every setting as they left it.

```json
{
  "version": 2,
  "active": 1,
  "sidebar": 28,
  "tabs": [{ "id": 4, "source": "/var/log/syslog", "title": "syslog", "level": "warn" }]
}
```

`active` is the position of the tab in front. Version 1 had no `sidebar`, `context`
or `limit`. New-tab values are for settings a saved desk does not have. A setting
that is in the file is used as it is.

## Closed tabs

The last 10 closed tabs can be reopened until the viewer quits. A reopened tab has
the same id, settings and position it had when it was closed, and it is in front.
