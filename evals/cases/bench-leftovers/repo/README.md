# loadwatch

Reads host load samples and shows when a machine was busy.

```sh
loadwatch day.csv --window 15m --limit 4
```

Input is a CSV file with a header and two columns: an ISO time and the load at
that time. An empty load means the collector missed that sample.

```csv
time,load
2025-03-01T00:00:00Z,0.42
2025-03-01T00:00:01Z,
2025-03-01T00:00:02Z,0.47
```

## API

| Function | Result |
| --- | --- |
| `parseSamples(text)` | `[{ at, load }]`, sorted by time, `load` is `null` for a gap |
| `peakLoad(samples, windowMs)` | the highest load in the window ending at each sample |
| `busySpans(samples, { windowMs, limit })` | `[{ from, to, peak }]` where the peak stays at or above `limit` |
| `summarise(samples, options)` | totals plus the busy spans |

The window ends at the sample and includes it. A sample exactly `windowMs` old
is outside the window. The peak is `null` when the window only holds gaps.

## Development

`npm test` runs the tests. `npm run sample` writes a full day of one-second
samples to `day.csv`, which is handy for profiling.
