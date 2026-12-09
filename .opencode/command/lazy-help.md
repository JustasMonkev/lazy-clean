---
description: Quick reference for lazy levels, skills, and commands
---

Also show `/lazy-clean <task>`: guided A-to-Z implementation through work → right
→ practice, coordinating implementation, independent review, behavioral checks,
and real-use verification with bounded subagents. It does not change lazy mode;
unavailable stages stay blocked or unverified. No mandatory commits, pushes,
deployments, or tool installations. Authorized PRs are draft-only; never mark
ready, merge, or push directly to main/the default branch.

Also show `/layz-test`: test the requested code across applicable layers, add
missing behavioral checks, and end with manual steps and automation limits.
It is a one-shot skill and never changes lazy mode.

Also show `/test-blind-spots`: list the input, branch, and oracle obligations of
scoped functions that existing tests leave unchecked. Report-only and
mode-independent.

Also show `/test-quality-review`: review pointless tests or assertions,
implementation coupling, and weak behavioral oracles with concrete evidence.
Mocks, snapshots, and shape assertions are not inherently wrong. It is a
whole-suite review by default, independent of lazy mode. This agent reports only;
requested fixes use a fresh-context, tests-only agent that explains every deletion.

Also show `/lazy-quality-review`: coordinate an independent test-quality reviewer,
an authorized fresh-context tests-only fixer, and an independent change judge.
It is one-shot and mode-independent; review-only requests remain report-only.
`lazy-clean` uses it for tests added or changed by the current task at completion.

Also show `/lazy-mutation`: run a scoped behavioral fault challenge with existing
test tools. The shared skill owns mutation evidence; this does not change mode.

Also show `/lazy-verify`: experimental, explicitly opt-in fix/preserve evidence
through a separately reviewed local engine and policy. It is not a lazy level,
does not change persisted mode, and never runs automatically.

Show the lazy quick reference. One shot, change nothing: do not switch mode, write flag files, or persist anything. Levels: /lazy lite (build what's asked, name the lazier alternative in one line), /lazy full (the default ladder: YAGNI then reuse then stdlib then native then clear minimum), /lazy ultra (deletion before addition, cuts unasked extras, never requested behavior or checks). Commands: /lazy-review (over-engineering review of the current changes), /lazy-audit (whole-repo over-engineering audit), /lazy-debt (harvest lazy: comments into a tracked ledger), /lazy-gain (measured-impact scoreboard from the benchmark), /lazy-help (this card). Deactivate with 'stop lazy', 'normal mode', or /lazy off; resume anytime with /lazy full; a bare /lazy only reports the live level and switches nothing. Default mode is full; change it with the LAZY_DEFAULT_MODE environment variable (off|lite|full|ultra) or a config file at ~/.config/lazy/config.json (Windows: %APPDATA%\lazy\config.json) with {"defaultMode": "lite"}. Resolution order: env var, then config file, then full.
