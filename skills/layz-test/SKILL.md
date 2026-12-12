---
name: layz-test
description: >
  Find and reproduce bugs across applicable layers, add behavioral coverage, run
  the checks, and finish with manual testing steps automation cannot settle.
  Use when asked to fully test code, assess coverage or manual gaps, or invoke
  layz-test. Use existing tools; no benchmark framework.
---

# layz-test

Test the requested scope thoroughly with the smallest useful checks. Never
claim exhaustive coverage, bug-free code, or release readiness from passing
tests. Keep this a one-shot testing workflow; do not change lazy mode or hooks.

## Map the behavior

1. Read repository instructions, requirements and callers. Before reading the
   implementation and tests, state a falsifiable expectation for each risky
   behavior. If you already saw the code, ground it in a separate source such
   as a consumer or a worked example. Use the requested files or diff; if none
   is given, inventory the components and test suites. State the scope, revision,
   material assumptions, and completion criteria before running checks. Do not
   silently replace a whole-repository request with a sample.
2. Read pinned and installed tool versions and test commands from the project.
   Reuse its runner, fixtures, assertions, and installed dependencies. Do not
   download tools or add a framework merely to measure this workflow. For
   checks that rely on locked dependencies, use the repository's documented
   locked install in a disposable copy when permitted; otherwise report those
   checks as blocked.
3. Read the affected code and existing tests. Before generating tests, map
   contract → input/event → path → expected observable result → test.
   Derive expectations from requirements or established
   contracts, not the current implementation; label unclear expectations. Include
   representative happy paths alongside relevant boundaries and failure modes.
   - For each parameter, choose relevant equivalence classes and boundaries:
     missing/null, false/zero/empty, negative, and just below/at/above meaningful
     limits where the input contract permits them or defines their rejection.
     Account for interacting parameters when they change behavior; do not force
     irrelevant categories or generate a Cartesian product.
   - For relevant rejection, catch, fallback, and default paths, identify a
     concrete trigger and the observable outcome that distinguishes correct
     handling from silently taking the wrong path. Trace retries, restore/replay,
     cancellation, concurrency, and cleanup where relevant.
   - Assert contract-relevant values, object contents, state changes, and error
     semantics. Presence, type, length, or “throws something” alone is insufficient
     when the contract promises more; avoid incidental internal details.
   Keep this mapping compact, reuse existing tests where they prove the case,
   and record execution results alongside it.

Honor explicit exclusions, including requests for no security testing. Mark
excluded layers not run and do not execute them through a bundled suite.
Consider every remaining layer below. Run applicable checks; mark the others blocked,
not run, or not applicable with a concrete reason. Add domain-specific risks.

| Layer | What to check when applicable |
| --- | --- |
| Static/build | Lint, types, compilation, packaging, public API compatibility; formatters in check or dry-run mode. |
| Unit/property | Branches, boundaries, malformed input, invariants, generated cases. |
| Integration/contract | Real dependency boundaries, serialization, persistence, error semantics. |
| E2E/UI | Critical user flows, navigation, keyboard use, browser/device variants. |
| Resilience | Timeouts, retries, cancellation, races, partial failure, resource cleanup. |
| Security | Input validation, authorization, secret exposure, injection, unsafe paths. |
| Accessibility/visual | Automated accessibility checks and stable visual assertions; human usability gaps. |
| Performance | Existing budgets, realistic limits, leaks, and bounded resource use. |

## Execute and challenge

- Use the host's existing execution sandbox and permissions. Do not build or
  claim a new isolation boundary; a disposable copy is not a security sandbox.
- Use disposable copies for installs, mutation probes, old-code reproductions,
  and any command expected to write repository state, including snapshots,
  fixtures, and coverage. Prepare copies from a stable source revision or
  snapshot containing the requested inputs, including relevant uncommitted
  edits. Verify source bytes and behavior-relevant metadata, such as executable
  modes, against that captured state before execution; block checks whose
  required state cannot be captured or reproduced. Use independent regular
  source files, not links or Git metadata shared with the user's
  checkout. Do not follow links when preparing a probe; report checks requiring
  linked or special-file source inputs as blocked.
  Do not copy production credentials, user home state, or Git history and
  configuration into a probe. Use fixtures or sandbox credentials when needed.
  Record the tested revision and relevant uncommitted inputs or omissions. If
  required inputs or isolation are unavailable, report the check as blocked.
  Do not reconstruct user Git, home, or filesystem state or run destructive
  probes in place.
- Do not automatically copy generated files back. Apply test and snapshot
  changes through ordinary scoped edits after reviewing their contents,
  preserving existing user changes. If they cannot be applied safely, save a
  redacted patch and report the conflict. Keep redacted evidence the report
  cites outside disposable copies before deleting them, and report its path.
- Run existing relevant tests first. Add small, rerunnable tests for uncovered
  behaviors, including negative cases; use real code, not a copied algorithm.
  For a whole-repository request, work through the inventory and report every
  remaining component. Test count and line coverage alone do not prove behavior.
- Actively look for defects, not just passing coverage. Write concrete failure
  hypotheses from callers and contracts, then challenge them with boundaries,
  malformed input, generated cases, and adverse event ordering as applicable.
  Use an independent oracle or invariant; a test that repeats the implementation
  cannot establish correctness. Follow suspicious results through real callers.
- Challenge unmodified code before planting faults. For each hypothesis name
  the smallest input that distinguishes the promised behavior from a plausible
  wrong one. Vary one condition while the others permit the operation. Include
  interacting values, e.g. two different inputs that share a derived key.
- For generated cases, use the repository's existing property-testing tool or
  plain loops; do not add a dependency for them. Fix or record the seed so a
  failure replays, and keep each failing generated input as a fixed regression
  test.
- With Node 18+ and no suitable project generator, use the bundled
  [generate.mjs](scripts/generate.mjs) in a disposable probe. Import it from
  this skill, not from a committed project test. For example:

  ```js
  const traces = generateCases(next, {depth: 3, limit: 500});
  const cases = selectCases(traces, obligations, 8);
  ```

  Supply a pure `next(prefix)` returning possible events in fixed order,
  including defined refusals. Use small ordered domains with boundary and
  ordinary values. The iterator emits nonempty traces shortest first; the
  limit counts all prefixes. Treat inputs as read-only. Run each trace if
  affordable. Otherwise `selectCases` takes a bounded iterable and greedily
  picks up to the requested count by new obligation keys, breaking ties in
  input order. Return stable keys from `obligations(trace)` for decisive input
  classes and state transitions, including those for the same entity across
  calls. Derive these from the contract, not observed failures. Assert results
  independently; selected inputs alone prove nothing.
- For stateful behavior, list the initial state, public actions, when each is
  allowed, and what must change or stay true after each step. Replay short
  sequences from fresh state, shortest first. Try a refused step followed by
  a valid one, retries after partial success, and late completions in both
  orders where applicable. Check
  each result, side effect and invariant through real callers, including the
  next consumer of a persisted or returned value. Check the required refusal
  (error vs no-op) and any state that must survive it.
- Bound cases, depth and time. Record limits and unexplored paths. On failure,
  remove steps and simplify values only while the same assertion still fails
  from a clean start. Recheck that each event is possible: preserve prerequisites
  and distinguish repeated operations even when their inputs match. Keep the
  original trace and pin the reduced reproducer. A sample is not a proof.
- Confirm each bug with a minimal failing assertion on the unmodified code:
  record the contract, input or event sequence, expected and actual behavior,
  and affected caller. Separate confirmed defects from unclear requirements,
  environment failures, and synthetic mutations. If none is confirmed, say so
  and list the hypotheses tested; never invent a finding to meet a bug quota.
- Run commands non-interactively, never in watch mode. Give external work a
  timeout and a bounded workload. Keep setup services alive until their
  dependent checks finish. Run each command only where the host can manage its
  spawned process tree; otherwise report the check as blocked. Terminate that
  tree on success, failure, timeout, cancellation, and partial setup. Clean up
  listeners, timers, temporary copies, and mutations on those exits; report
  cleanup failures. Use isolated test data. Run destructive or costly external
  checks only within authorization; report missing prerequisites instead of
  inventing credentials. Never call a live payment, email, SMS, or other
  third-party account unless it is an isolated sandbox or the user approves;
  otherwise report it as blocked automation.
- Prove a risky test can fail: run the same new test, unchanged, in a disposable
  copy against the pre-fix product state needed for that behavior, including
  relevant dependency and configuration versions. Its intended assertion fails
  there and passes against the fix; if that state cannot be supplied, report
  regression proof as blocked. For the alternative targeted-mutation workflow, follow
  [lazy-mutation](../lazy-mutation/SKILL.md), which owns fault selection,
  baseline/mutant/restoration evidence, and result classification.
- Do not weaken assertions, skip failing cases, or change production behavior
  just to get green. Fix product defects only when the user has requested fixes
  for this task; a supplied file or diff is testing scope, not authorization to
  change production behavior. Otherwise retain the failing reproducer and report
  the defect. Separate pre-existing failures from new ones.
- Compare the task-owned diff before reporting; preserve pre-existing edits and
  report other changes instead of reverting them. If source changed after
  testing, rerun affected checks or report the newer state as untested.
- Rerun affected checks after test edits. Review TS/JS changes with the installed
  slop checker when available; its clean result is not behavioral evidence.

## Finish with evidence and manual testing

Report the tested revision/worktree and environment, changed tests, the behavior
table, exact commands, exit status, assertion results, and evidence/log paths.
Before saving, applying, or sharing commands, results, logs, evidence, patches,
tests, or snapshots, redact credentials and sensitive data. Use rerunnable
placeholders and explicitly note each redaction without exposing its original
value. If redaction cannot produce usable content, report the affected output
as blocked.
Use **pass**, **fail**, **blocked**, **not run**, and **not applicable** explicitly.
Record skips and retries; a flaky pass does not erase an earlier failure. Never
describe a planned, empty, or blocked run as tested. State remaining coverage
and uncertainty even when every executed check passes.

End with **Manual testing still needed**:

| Check | Steps and expected result | Why automation cannot settle it here | How to enable automation, if possible |
| --- | --- | --- | --- |

Distinguish human judgment (usability, screen-reader experience, real hardware)
from an automatable check blocked by this environment (missing browser, service,
credentials, OS, or dependency). Give the exact blocker and a rerunnable command
or prerequisite for blocked automation; do not call it inherently manual. Do
not use generic manual checklists unrelated to the code. If no human checks
apply, say so and list blocked automation separately. Passing scoped tests
still leaves untested behavior; never write “nothing needs testing” without
evidence for the stated scope.
