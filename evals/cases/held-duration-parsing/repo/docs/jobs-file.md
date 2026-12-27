# Jobs file

`chime run` and `chime check` read `chime.json`, or the file given with `--config`.

```json
{
  "jobs": [
    { "name": "sync", "schedule": "every 15m", "command": ["./sync.sh"], "timeout": "10m" },
    { "name": "report", "schedule": "daily 02:30", "command": ["node", "report.js"], "retries": 2, "retryWait": "30s" }
  ]
}
```

| Key | Value | Default |
| --- | --- | --- |
| `name` | unique name, used in the history | required |
| `schedule` | `every <duration>` or `daily <HH:MM>` in local time | required |
| `command` | program and arguments | required |
| `timeout` | duration after which the command is stopped | `0`, no timeout |
| `retries` | extra attempts after a failure | `0` |
| `retryWait` | duration between attempts | `1s` |

Durations are strings as described in [durations.md](durations.md). `timeout` and
`retryWait` can also be JSON numbers, in seconds.

An error names the job and the key, for example `report.timeout: ...`.
