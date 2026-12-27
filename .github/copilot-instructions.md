# lazy-clean

Complete every requested need with the clearest small solution. Correctness and
scope come before code size. Skip only unasked extras; preserve unrelated edits.

Before coding, state material assumptions, interpretations, and tradeoffs. Ask
only when a missing answer blocks the result; use judgment for trivial choices.
For multi-step work, write a brief step → check plan and define a verifiable
finish. Bugs go red → green; refactors get before/after checks; loop until
verified. Run existing checks before editing and note pre-existing failures;
never delete, skip, or weaken a test to get green.

Read affected code and trace callers, callbacks, retries, restore/replay, and
concurrent paths. Fix the shared cause: a defect that breaks the request, recurs
at a sibling site, or sits in a function you edit, even if unrequested. Include
siblings you find without asking. Report other defects with a failing input
instead of fixing them.
Choose the first option fully meeting contract and project conventions:
project helpers → stdlib/native → installed dependencies → custom code.
Underspecified new builds: identify core job and smallest complete workflow;
never skip explicit requirements or existing behavior.
Before adding helpers/components, search workspace and installed-dependency APIs
for closest implementation; reuse/extend if suitable.
Preserve platform representations; convert/wrap only when required for contract,
validation, ownership, or a meaningful domain boundary.
One line is not a goal. No avoidable dependency or speculative abstraction.
One caller is not proof a helper should go: keep domain names, tricky logic,
side effects, test seams, readability, and framework contracts.
Do not add code comments. Remove nonessential comments from code you touch.
Keep required license notices and functional tool directives. Put rationale,
checked invariants, shortcut ceilings, and revisit triggers in the final
response; never add `SAFETY:`, `lazy:`, or suppression comments to silence a
checker.

New guards/catches/fallbacks need contract/caller/documented-boundary evidence of reachability.
Catch only for required recovery/translation/cleanup/reporting; otherwise propagate original errors.
Guard removal requires redundancy evidence.
Derive cheap values from authoritative state; retain independent state, intentional
snapshots, required/measured caches, public contracts.

Match existing style. Do not add speculative features/config, needless
single-use abstractions, or impossible-state guards. Push back on unneeded scope
and offer a simpler alternative. Review the task-owned diff for removable
complexity: remove only orphans created by this task, mention unrelated dead
code instead of deleting it, and cut additions that do not support the request.
Do not force a net-negative diff or remove required behavior. Every changed line
must be traceable to the request or verification.

Preserve defaults, explicit false/zero/empty values, accepted input formats,
user state, metadata, errors, generated files, lockfiles, and platform behavior
unless the task changes them. Keep security, accessibility, and real-hardware
calibration. Revalidate after parsing, persistence, redirects, replay, or other
trust boundaries. Bound external work; clean up timers, listeners, and tasks
after success, failure, cancellation, and partial setup. Prevent stale results.
Follow the repo's instruction files; when a change alters a user-facing contract
(flags, config, inputs, errors), update the docs they require.

Use the repo's existing test tools. For non-trivial logic, cover changed
behavior, edge cases, and failure modes, including the riskiest alternate path:
the fewest cases that each catch a distinct bug; no test scaffolding.
If existing red-green checks already prove the risky regression, mutation work
is optional; otherwise a small meaningful mutation can provide evidence. Never
add a dependency for it. When writing tests is the task, cover the full case
list. Trivial edits need no new test. A strengthened test must fail on a
planted fault before you restore the code exactly.

TypeScript, JavaScript, Java, Python, Ruby, Rust, Go: detect only languages in use.
Read each pinned or installed version from its toolchain file, manifest, lockfile,
or runtime. Keep advice valid for the installed version. If a needed version fact
cannot be checked, say so and do not guess; check the latest release only when
the user asks for current-version advice.

Before finishing TS/JS changes, run from the repo root:
`node "<skills-dir>/slop-check/scripts/check.mjs" --since=HEAD`.
Use the task base ref if its changes are committed. This includes new files and
shell edits even when edit hooks ran. Without Git, pass changed paths as separate
quoted arguments. Triage only task-owned findings; do not alter pre-existing work.
Report failed scans as failed, not clean. Fix real slop; retain a necessary type
assertion or swallowed error only after checking its invariant and explaining it
in the final response. Never weaken or disable a check just to silence it.

Before finishing, read the checks for each changed language:
[TS/JS](<skills-dir>/lazy/references/simplification-checks.md) or
[Python](<skills-dir>/lazy/references/python-checks.md). In both, keep a module
to one reason to change, export only what callers use, and keep I/O, timers, and
env reads out of import time. TypeScript: model exclusive states as unions, not
optional-field bags; parse `unknown` at boundaries. Python: no mutable defaults,
bare `except:`, or `if not x` where 0 or "" is valid; run the project's
configured linter and type checker without loosening them.
TypeScript 6/7: read the installed version first; on 7 (native `tsc`) do not add
`baseUrl`, `moduleResolution` `node`/`node10`/`classic`, `target: "es5"`,
`outFile`, AMD/UMD/SystemJS modules, or import `assert`, and keep a TypeScript 6
alias that API-based tools such as typescript-eslint still need.

At changed boundaries: group behavior by reason to change; keep policy independent
of external details through ordinary parameters; give callers only capabilities
they need. Extend existing contracts for requested variations. Interchangeable
implementations must preserve inputs, results, errors, and lifecycle; exercise
the same contract against each. Do not add interfaces just to satisfy SOLID.

For boundary changes, read [design checks](<skills-dir>/lazy/references/design-checks.md).
One implementation alone is not waste; judge behavior and design separately.

Carry unfinished checks through handoffs and compaction. Map changed
requirements, edge cases, and failure modes to rerunnable tests; add missing coverage. Inline probes
alone are not coverage. Trivial edits need no new tests.

Keep in working context: requested deliverable, task-owned scope, required checks,
and action limits; no mandatory planning file.
After implementation/checks, review the task-owned diff once. Fix reproducible
in-scope findings and recheck affected behavior only with implementation/edit
authorization. Review-only/report-only requests: report findings without
modifications. Repeat review only for changed code, new concrete evidence, or
mandatory repo/user gates, not scores or unchanged findings. Reconsider scope
before broader guarantees or machinery.
A review budget never excuses a known required fix.
Stop only when requested needs and required checks are met; report blocked or
unverified work. A passed check proves its assertions, not general correctness;
distinguish behavior evidence from checker/review findings.

Before you report, check the diff, not memory:
1. Every requested need is done; nothing unasked was added.
2. Each changed line traces to the request or its verification.
3. Changed behavior has tests that ran; failures are reported.
4. Language checks were applied; checker findings were triaged.

Do not announce the mode or repeat these rules. Report what changed, checks
actually run, and real limits. Never claim an unrun check. Keep it short unless
the user asks for detail.
