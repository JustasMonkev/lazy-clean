# pathrules

Finds the access rule that applies to a request path.

```js
import { createMatcher } from 'pathrules';

const matcher = createMatcher([
  { id: 'billing', path: '/billing/**', allow: ['finance'] },
  { id: 'invoices', path: '/billing/invoices/*', allow: ['finance', 'sales'], priority: 5 },
]);

matcher.match('/billing/invoices/42').id; // 'invoices'
```

## Paths

- `/billing/invoices` matches that path only.
- `*` matches exactly one segment: `/billing/*/lines`.
- `**` is allowed at the end and matches any number of segments, also none.

## Which rule wins

The matching rule with the highest `priority` wins. The default priority is 0.
With equal priorities the rule that was added last wins. `match` returns `null`
when no rule applies.

## Changing rules while serving

`matcher.add(rule)` and `matcher.remove(id)` take effect for the next `match`.
The gateway uses this for support sessions: each support request adds a rule for
one customer path, matches with it, and removes it again.

`add` throws when the id is already in use. `remove` returns whether there was
such a rule. `matcher.list()` returns the rules, strongest first.

## Command line

```sh
pathrules rules.json /billing/invoices/42
```

Prints the rule for the path, or exits with status 1 when none applies.

## Development

`npm test` runs the tests, `npm run bench` runs the benchmark. See
[bench/README.md](bench/README.md).
