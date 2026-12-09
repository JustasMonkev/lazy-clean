---
name: lazy-help
description: >
  Quick-reference card for all lazy modes, skills, and commands.
  One-shot display, not a persistent mode. Trigger: /lazy-help,
  "lazy help", "what lazy commands", "how do I use lazy".
disable-model-invocation: true
---

Display only; no mode, flag files, persistence, or config/update execution.

| Level | Trigger | Behavior |
| --- | --- | --- |
| Lite | `/lazy lite` | Requested work + one-line lazier alternative. |
| Full | `/lazy full` | YAGNI → reuse → stdlib → native → clear minimum. |
| Ultra | `/lazy ultra` | Cut extras, not requested behavior/checks. |

Persists until changed/session end. "Stop lazy", "normal mode", `/lazy off`: off.
`/lazy full`: resume. Bare `/lazy`: live level only.

| Skill | Trigger | Purpose |
| --- | --- | --- |
| lazy | `/lazy` | Simplest working solution. |
| lazy-review | `/lazy-review` | Diff over-engineering report. |
| lazy-audit | `/lazy-audit` | Ranked repo complexity report. |
| lazy-debt | `/lazy-debt` | `lazy:` comments → debt ledger. |
| lazy-gain | `/lazy-gain` | Recorded evidence, not project savings. |
| lazy-help | `/lazy-help` | This card. |
| lazy-clean | `/lazy-clean` | Guided A-to-Z implementation: work → right → practice with bounded subagents. |
| lazy-quality-review | `/lazy-quality-review` | Independent test reviewer → authorized fresh-context tests-only fixer → change judge; mode-independent. |
| slop-check | `/slop-check` | TS/JS checker + manual checklist. |
| lazy-verify | `/lazy-verify` | Experimental opt-in fix/preserve evidence; requires reviewed local engine/policy; mode-independent. |
| lazy-mutation | `/lazy-mutation` | Fresh-context mutation worker; handoff under 400 words; baseline, mutant, restoration evidence. |
| **layz-test** | `/layz-test` | Run tests, fill gaps, explain manual checks. |
| test-blind-spots | `/test-blind-spots` | Per-function input, branch, and oracle gaps in existing tests; report-only. |
| test-quality-review | `/test-quality-review` | Whole-suite test-value audit; report-only, fresh-context tests-only fixer when requested; mode-independent. |

Codex: `@lazy`, `@lazy-review`, `@lazy-quality-review`, `@lazy-help`, `@layz-test`, `@test-blind-spots`, `@test-quality-review`. Claude Code: slash
forms. OpenCode: `/lazy*` commands (including `/lazy-clean`) + `/layz-test` +
`/test-blind-spots` + `/test-quality-review`; `slop-check` is a name/description-invoked skill.

Use `$lazy-clean <task>` in Codex or select Lazy Clean in its skill picker.
Claude plugin installs use `/lazy-clean:lazy-clean <task>`; skills-only Claude
and OpenCode use `/lazy-clean <task>`. It coordinates discovery, implementation,
independent review, checks, and real-use verification without changing lazy mode.
Unavailable stages stay blocked or unverified; commits, pushes, deployments,
and tool installations are not mandatory steps. Authorized PRs are draft-only; never mark
ready, merge, or push directly to main/the default branch.

For lazy-mutation, use `$lazy-mutation <scope>` in Codex,
`/lazy-clean:lazy-mutation <scope>` in the Claude plugin, or
`/lazy-mutation <scope>` in skills-only Claude and OpenCode.

For test-quality-review, Codex CLI also supports `$test-quality-review`; select
Test Quality Review in Codex's skill picker. Claude plugin installs use
`/lazy-clean:test-quality-review`; skills-only installs use `/test-quality-review`.
All hosts share the same instructions. Without clean-context delegation, pass
the report and fixer instructions to a new session instead of editing as reviewer.

Use `$lazy-quality-review` in Codex CLI or select Lazy Quality Review in the skill
picker for the coordinated workflow. Claude plugin installs use
`/lazy-clean:lazy-quality-review`; skills-only installs use `/lazy-quality-review`.
`lazy-clean` invokes it for task-owned added/changed tests at completion. It does
not turn report-only requests into edit permission or run after every edit.

Test-quality findings explain the defect a check can miss and recommend keeping,
strengthening, replacing, or removing it. Mocks, snapshots, and shape assertions
can be useful when they verify a real contract; they are not blanket findings.
Explicit recent-test scopes can narrow the audit. The fixer may delete genuinely
pointless tests and must explain every deletion; production code stays unchanged.

## Defaults/updates

Session default: auto-active `full`. Priority: env > config > `full`.
Env: `export LAZY_DEFAULT_MODE=ultra`. Config: `{ "defaultMode": "lite" }` in
`~/.config/lazy/config.json` (Windows `%APPDATA%\lazy\config.json`). `off` disables
auto-activation; enable with `/lazy lite|full|ultra`.

Checkout (`claude --plugin-dir`/`claude plugin marketplace add`): `git pull`,
`/reload-plugins`. Skills-only: re-copy `skills/*` to `~/.claude/skills/`.
Unknown `/plugin`: update Claude Code (`npm install -g @anthropic-ai/claude-code@latest`
or `brew upgrade claude-code`), restart. Other hosts: own updates.

https://github.com/JustasMonkev/lazy-clean
