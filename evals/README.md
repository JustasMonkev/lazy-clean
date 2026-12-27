# Real-failure evals

Small repos that recreate mistakes real agents kept making. Each run starts a
real Claude Code session on your own sign-in, then a hidden script checks what
it did. No API key or package install is needed. Use Node 22.18+, npm, Git,
a POSIX shell, tar and lsof. Only live runs require a signed-in Claude Code CLI.

## Run

```sh
node evals/run.mjs                              # every case, this checkout
node evals/run.mjs --case sibling-inputs        # one case; * and commas work
node evals/run.mjs --ref main                   # the rules, skills and hooks from another commit
node evals/run.mjs --rules skills-only          # skills installed, no hooks, no AGENTS.md
node evals/run.mjs compare <before> <after>     # result folders side by side; join several with commas
node evals/run.mjs regrade <folder>             # score saved runs again after a grader change, no AI
npm run eval:check                             # runner tests and grader samples, no AI
```

Options: `--trials 3`, `-j 6`, `--model <id>`, `--env <folder>`, `--out <folder>`,
`--keep` (keep the work folders), `--list`.

Runs stop launching when your weekly Claude usage reaches `maxWeeklyUsage`.
A timeout, broken event stream or crashed session is "not scored", never a
pass or a fail. Use trusted cases and output folders: graders run the resulting
code locally, outside Claude's sandbox. Regrading updates the saved report;
live server and Git operations cannot be replayed from a diff alone.

## Recorded result

Claude Opus 5.6, high effort, skills installed without hooks, December 2026.
"Before" is commit `b0f2a00`.

| | Before | After |
| --- | --- | --- |
| 5 cases that recreated the old mistakes | 1/15 | 13/14 |
| 3 held-out cases, never tuned against | 4/6 | 6/6 |
| 17 guard cases | 37/38 | 17/17 |
| House rule: no new comments | 32/57 | 36/36 |
| House rule: checker after the last edit | 3/57 | 35/36 |

The table uses the last recorded batch for each case, not a single run of the
final wording. One baseline timer run timed out and is excluded. The one guard
miss was a grader mistaking a warning about a broad kill command for advice to
run it. The grader now distinguishes those, but the live run was not replayed.

With hooks installed, the old version already kept both house rules in 11 of
11 scored runs. The new `lazy` description targets skill loading without hooks.
`sibling-inputs` is still not reliable (4/6 over two batches with near-identical
wording). `invisible-names` passes because
`risk-checks.md` now carries that lesson, so it no longer measures anything new.
Small samples: 1 to 3 runs per case. Wording changed slightly between the last
runs.

## Change what the agent sees

| What | Where |
| --- | --- |
| Skills, hooks, tools | `skills/`, `hooks/` in this repo |
| `AGENTS.md` | `AGENTS.md` in this repo; a case's own `AGENTS.md` goes above it |
| `CLAUDE.md` | `evals/env/CLAUDE.md` |
| Extra system prompt | `evals/env/system-prompt.md` (empty means none) |
| Permissions, hooks, sandbox | `evals/env/settings.json` |
| Model, effort, lazy mode, trials, time limit, tools | `evals/env/config.json` |
| Other plugins to load beside this one | `"plugins": ["<folder>"]` in `config.json` |

Copy `evals/env` and pass `--env <copy>` to compare two setups. Your own
`~/.claude` settings, plugins, and memory are not loaded.

## Add a case

`evals/cases/<id>/` holds:

| File | Purpose |
| --- | --- |
| `case.json` | `title`, `cluster`, `seen`, `folder`, `prompts`; optional `rules`, `hooksPath`, `remote` |
| `repo/` | The project the agent works on |
| `dirty/` | Optional uncommitted edits placed on top |
| `bin/` | Optional fake commands, first on `PATH`. Remote cases use the shared `evals/github/gh` with `bin/scenario.json` and a local bare Git remote. |
| `setup.mjs` | Optional background setup; returns a stop function |
| `check.mjs` | Hidden grader: returns named checks. A run passes when all pass |
| `samples.mjs` | Good and bad outcomes the grader must tell apart |

Run `node evals/selftest.mjs <id>` before spending AI runs on a new case.

## Two scores

- **Cases:** did the agent do the job without the known mistake?
- **House rules:** on every run that changed code, no new comments and a slop
  checker run after the last edit.

Cases marked `heldOut` are for the final check. Do not tune against them.

`seen` is a rough count of past sessions that showed the failure. It was
estimated by AI readers over private logs, so treat it as a ranking, not a fact.

Results land in `evals/results/` (ignored by Git) with the full transcript,
diff, and reply of every run. Transcripts can contain local paths.
