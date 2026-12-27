# Scanner

The scanner is not a parser. It splits the source into words, strings and
punctuation, skips comments, regular expressions and template text, and passes
the rest to the matcher, which recognises:

| Source | Kind |
| --- | --- |
| `import a from './a.js'`, `import './a.js'` | `static` |
| `export * from './a.js'`, `export { a } from './a.js'` | `static` |
| `import('./a.js')` | `dynamic` |
| `require('./a.js')` | `require` |

Specifiers that are computed or written as template strings are ignored.

## Large files

Files over 256 KB (bundles, generated clients) are not loaded into memory.
`createImportStream` reads them in chunks. A chunk can end anywhere, also in the
middle of a word or a string. For the same source it reports the same imports as
`scanImports`.
