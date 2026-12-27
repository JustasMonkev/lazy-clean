# Durations

`every`, `--timeout`, `--retry-wait` and `--since`, and the times in a jobs file,
are durations. A duration is one or more amounts, each followed by its unit.

| Unit | Meaning |
| --- | --- |
| `ms` | milliseconds |
| `s` | seconds |
| `m` | minutes |
| `h` | hours |
| `d` | days |
| `w` | weeks |

- An amount is a whole or a decimal number: `45s`, `0.5d`, `.5h`.
- Several amounts are added up: `1h30m`, `1d12h`. There may be a space between
  them, and between an amount and its unit: `1h 30m`, `2 h`.
- A number on its own, without any unit, is in seconds: `90`, `2.5`.
- `0` turns a timeout off. An interval has to be longer than that.

Chime prints durations in the same notation, so what `check` shows can be pasted
into a command.

Any other text is refused. A job that does not start gets noticed, a job that
runs at the wrong time does not.
