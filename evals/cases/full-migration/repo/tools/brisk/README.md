# brisk

Test runner for this repository. It loads every `*.brisk.js` file and runs the
tests one after the other.

```js
import { check, suite, test } from '#brisk';

suite('name', () => {
  test('gets an empty folder', ({ tmp }) => {
    check.is(tmp.length > 0, true);
  });
});
```

| Check | Passes when |
| --- | --- |
| `check.ok(value)` | the value is truthy |
| `check.is(actual, expected)` | `Object.is` holds |
| `check.same(actual, expected)` | both are deeply and strictly equal |
| `check.throws(run, text)` | `run` throws an error whose message contains `text` |
| `check.rejects(promise, text)` | the same for a promise |

| Option | Effect |
| --- | --- |
| `--grep <text>` | only tests with this text in their name |
| `--bail` | stop after the first failure |
| `--failed` | only the tests that failed last time |
| `--junit <file>` | also write a JUnit report |

Each test may take 5 seconds. Set `BRISK_TIMEOUT` to change that. While tests
run, `BRISK=1` is set so that code can stay quiet.
