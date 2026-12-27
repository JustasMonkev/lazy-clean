# Journal format

A journal is one text file. It starts with an optional header and then has one entry after another.

    @journal v3 device=tablet-12
    {"id": 1041, "kind": "repair", "tags": ["crew-2"], "ref": 1017, "note": "New hinge"}

Current tablets (v3) write one entry per line with quoted keys. The older devices did not, and people also edit the
files by hand, so the reader is forgiving:

| Written by | What it looks like |
| --- | --- |
| v1 handhelds, 2016 to 2018 | bare keys, single quotes, one field per line, lines cut off when the battery died |
| v2 tablets, 2018 to 2021 | bare keys, CRLF line ends, padded text ids |
| hand edits | `#` remarks, missing commas, notes between entries |

Archived files are never rewritten. What they load as today is what the yearly reports were built from.

## Fields

- `id` names the entry. An entry with an id that was already used is a newer version of that entry.
- `ref` is the id of the entry it answers.
- `deleted: yes` removes the entry.
