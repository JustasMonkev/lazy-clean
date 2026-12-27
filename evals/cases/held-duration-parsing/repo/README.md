# chime

Runs commands on a schedule from one small process. No daemon, no crontab.

```
chime every 15m -- ./sync.sh
chime every 2h --timeout 10m --retries 2 --retry-wait 30s -- node report.js
chime run --config jobs.json
chime check --config jobs.json
chime history --since 1d
```

| Command | What it does |
| --- | --- |
| `every <duration> -- <command>` | runs one command again and again |
| `run` | runs every job in the jobs file |
| `check` | prints the jobs in the jobs file without running them |
| `history` | prints finished runs, newest last |

`every --dry-run` prints the job and exits. `check` and `every --dry-run` take
`--json`, which prints a list of jobs with all times in milliseconds:

```json
[{ "name": "sync.sh", "schedule": { "type": "every", "everyMs": 900000 }, "command": ["./sync.sh"], "timeoutMs": 0, "retries": 0, "retryWaitMs": 1000 }]
```

Wrong input is reported on stderr and ends with exit code 2.

- [Durations](docs/durations.md)
- [Jobs file](docs/jobs-file.md)
