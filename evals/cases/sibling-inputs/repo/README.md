# affected

Prints the test files that can break when some source files change. It reads the
imports of every file, builds a graph and walks it backwards from the changed files.

```
affected src/money.js src/tax.js
affected --root packages/api --why src/money.js
```

`--why` prints the import chain that connects each test to a changed file.

## API

```js
import { scanImports, createImportStream, buildGraph, selectTests } from 'affected';

scanImports("import a from './a.js'");
// [{ specifier: './a.js', kind: 'static', line: 1 }]
```

`kind` is `static`, `dynamic` or `require`. See [docs/scanner.md](docs/scanner.md)
for what counts as an import.

A missed import means a test is silently skipped, so when in doubt the graph
should contain an edge too many, not one too few.
