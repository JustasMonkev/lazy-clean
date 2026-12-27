# fieldlog

Reads the journals our field tablets write and turns them into threads.

```js
import { loadJournal } from 'fieldlog';

const { device, entries, ignored } = loadJournal(text);
```

- `parseJournal(text)` returns `{ version, device, entries, ignored }`. Each entry is `{ line, fields }`.
- `mergeEntries(entries)` folds later versions of an entry into the first one and counts `revisions`.
- `linkEntries(entries)` follows `ref` and adds `depth` and `root`.
- `loadJournal(text)` does all three.

A journal that cannot be read throws a `JournalError` with `line`, `column` and `reason`. The office app shows the
message to the crew, so they can fix the file by hand.

`fieldlog <file>...` prints one summary line for each file. The nightly job runs it over the new uploads and over
everything in `data/archive`.

See [docs/format.md](docs/format.md) for the file format.

    npm test
    npm run bench
