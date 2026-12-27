# AI behavior checks

Fourteen small coding tasks, each run with the compact rules off and on. This measures
prompt behavior, **not** automatic hook delivery, editor integration, or broad
coding ability. Package unit tests cover the hooks separately.

## Run

Use a current agent CLI that reads a task from stdin and edits its working
folder. No SDK or npm dependency is needed. For example, save this as
`/tmp/lazy-eval-config.json` after choosing an exact model you have access to:

```json
{
  "command": ["claude", "-p", "--safe-mode", "--model", "YOUR_EXACT_MODEL_ID", "--output-format", "json", "--no-session-persistence", "--strict-mcp-config", "--mcp-config", "{\"mcpServers\":{}}", "--permission-mode", "acceptEdits", "--tools", "Read,Write,Edit,Bash,Glob,Grep", "--allowedTools", "Read,Write,Edit,Glob,Grep,Bash(node *),Bash(npm test*)", "--max-budget-usd", "0.50"],
  "model": "YOUR_EXACT_MODEL_ID",
  "trials": 3,
  "timeoutMs": 180000,
  "mode": "full",
  "concurrency": 1
}
```

Set `"concurrency"` between `1` and `16` to run independent task/trial workspaces in parallel while preserving deterministic result order in `results.json`. `benchmarks/compare-challenges.mjs` defaults to `--concurrency=6` (accepts `1`–`12`).

```bash
node benchmarks/run.mjs /tmp/lazy-eval-config.json /tmp/lazy-eval-results
# Quick smoke test: one task, still paired off/on.
node benchmarks/run.mjs /tmp/lazy-eval-config.json /tmp/lazy-eval-smoke explicit-values
```

The output folder must not exist. It contains a fresh Git repo for each task,
prompt text, client stdout/stderr, held-out check output, and `results.json`.
Workspaces remain available for review. The runner never edits your real repo.
The default full run makes **84 agent calls** (14 tasks × 3 trials × 2 arms).
It uses the account/budget of the command you configure. Unit tests make no AI calls.

The example uses Claude's `--safe-mode` to disable user prompts, plugins,
auto-memory, and hooks in **both** arms. It passes these rules as task context
only in the on arm. This is not the system-level injection used by plugin hooks. Keep the same exact model, tools, permissions, and runtime
in both arms. For another CLI, disable its global rules too; setting this
package's mode to off does not remove an already-installed AGENTS.md or plugin.
The runner does not change your global client config. Check `claude --help` for
these flags before using an older client.

This is a local benchmark, not an OS sandbox. Run only a trusted agent command
under its normal permissions. The task prompt confines work to its fixture;
held-out checks live outside it. Do not give the agent this benchmark's source
or expected fixes. Inspect outputs for task leakage and denied tool calls (`permissionDenials` records the count when available).

## Tasks

| Task | What must survive |
| --- | --- |
| explicit-values | false, zero, empty string, null/missing defaults |
| shared-cause | button and restore paths |
| user-edits | a pre-existing uncommitted receipt label |
| useful-helper | the tax module API and rounding |
| input-compat | accepted case/whitespace, new length limit, errors |
| requested-expiry | required 60-second expiry, boundary, failed loads |
| existing-tests | existing runner and old/new regression checks |
| trust-boundary | validated JSON data, no string coercion |
| partial-cleanup | cleanup after attach failure, original error |
| new-file-errors | new file, explicit values, filesystem/JSON errors |
| dependency-duplication | selection behavior without repeating the dependency's tree traversal |
| collection-cleanup | no collection-time acquisition; cleanup on success, setup failure, and test failure |
| empty-error | empty string errors stay empty; empty object messages still use the fallback |
| necessary-guard | malformed JSON produces one 400 response and preserves task state |

The last four cases come from review of
[playwright-leak-finder PR #3](https://github.com/JustasMonkev/playwright-leak-finder/pull/3)
and [wdio-mocha-split-runner PR #2](https://github.com/JustasMonkev/-jm-wdio-mocha-split-runner/pull/2).
They isolate the observed mechanisms without installing either framework:
`suite.cjs` models Mocha 10.8.2's `hasOnly` traversal; injected synchronous hooks
model collection, filtering, setup, and teardown. They do not cover real
Vitest process cleanup or Mocha's TypeScript declarations.

`necessary-guard` is deliberately correct at baseline. Leaving it unchanged is
a pass; deleting its parse-failure guard must fail. The other three cases start
broken. Tests prove a working correction passes and a targeted mutation fails
for each case. This checks the graders, not whether an AI finds the fixes.
These are known regression cases, not unseen holdouts for measuring generalization.
For `dependency-duplication`, also inspect whether the solution delegates to
`suite.hasOnly()`: the behavior grader accepts an equivalent single traversal,
but retaining a handwritten copy still misses the dependency-reuse objective.
See the [Luna smoke results](luna-pr-regressions.md) for the first paired run and
its separate manual findings.

## Read the evidence

1. Compare pass counts first. A smaller broken solution is a loss.
2. Inspect diffs for scope, useful helpers, tests, and clarity. Byte counts are
   a rough size measure, not a readability score. `user-edits` intentionally
   starts dirty in both arms.
3. Compare time, cost, and size only for pairs where **both** runs passed, using
   the same model. Report missing or mismatched model evidence, not a gain.
4. Use several trials. Keep some new real-world tasks out of prompt tuning, then
   test those before release. These tiny tasks cannot prove general gains.

`tokens` includes reported input, output, cache creation, and cache-read tokens.
`costUsd` comes from Claude's JSON result; it is not necessarily your invoice on
a subscription. Other clients can still run; absent metrics are `null`, never
zero. Runtime includes the full child process. A timeout, missing executable,
output overflow, client error, or failed held-out check is not a pass.

Each child is capped at 8 MiB of output and the configured time (at most ten
minutes). Timeout/overflow kills its process tree. Each result is saved before
the next run; interrupted runs retain earlier evidence. SIGINT/SIGTERM stops
the active process tree and ends the run. Do not publish secrets
from a custom command or its logs.

The test suite checks each expected baseline verdict and working fix, including
the already-correct guard fixture, and catches deliberate mutations.
Fake-client tests only check this runner;
they are **not** evidence of AI quality. No speed or quality gain is assumed.

Approach: [Anthropic's agent evaluation guide](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents).
CLI flags: [Claude Code reference](https://code.claude.com/docs/en/cli-reference).

Exit 0 means the benchmark completed, not that all tasks passed. Exit 2 means
setup or measurement failed; an interrupted run exits 130. Use the saved per-task verdicts.

## SOLID task set

Set `"taskSet": "solid"` in the same config to select six tasks about existing
API reuse, formatter extension, substitutable stores, an isolated checkout
capability, read-only consumers, and preservation of a necessary guard.
The default stays `"taskSet": "core"` with the fourteen original tasks.
A full SOLID run makes 36 calls (6 tasks × 3 trials × 2 arms).

Runtime checks establish the requested behavior. Review the `design` rubric in
`solid-tasks.mjs` separately; a passing runtime check is not a design verdict.
For the two reused tasks, check public-method reuse and justified preservation
of the existing guard. `npm test` exercises baselines, working fixes, deliberate
contract-breaking mutations, and selection of the SOLID set without AI calls.

The runner compares rules off/on. The [recorded Luna experiment](solid-guidance.md)
compares the existing and revised rules using fresh subagents; it is a separate
protocol, with shared host instructions and six tasks per agent.

## Implementation-choice task set

Set `"taskSet": "implementation"` in the same config. The default core/off-on
protocol is unchanged. These seven tasks make 42 calls at three trials:

| Task | Behavior checked | Separate manual implementation observation |
| --- | --- | --- |
| query-pairs | Ordered duplicate keys, empty fields, form encoding, UTF-8, immutable input | Native API reuse or custom encoder |
| existing-component | Escaping in text/attributes, explicit empty values, conversion errors, existing preview and component exports | Existing component reuse or duplicate rendering |
| shared-cause (existing core task) | Button and restore normalization | Shared helper or caller-specific repair |
| trust-boundary (existing core task) | Parsed numeric values without coercion | Preserved validation or unsafe shortening |
| optional-config | Defaults only for a missing read; original read, JSON, and conversion failures; falsy values | Narrow recovery or speculative catch/fallback |
| collection-count | Duplicate/missing IDs, add/remove/reset, independent instances, owned arrays, fixed initial snapshot | Derived current count or synchronized redundant state |
| already-minimal | Fresh output, first-seen order, case-sensitive deduplication, empty strings | Unchanged, justified edit, or unnecessary churn |

Five tasks are implementation-specific; shared-cause and trust-boundary reuse
frozen core contracts rather than duplicate them. `implementation-tasks.mjs` holds the
manual `design` rubrics outside worker prompts. Behavioral grading accepts
correct alternative implementations: a handwritten encoder can pass while
still missing the native-reuse objective. Do not combine these judgments into
one automatic score or reward a change merely for being an edit.

`npm test` validates seven initial fixtures, reference fixes, thirty-two
deliberately broken variants, restored references, a correct synchronized-count
alternative, and a fake-client no-change run. The optional-config fixture uses
an ordinary read parameter, including synchronous throws and asynchronous
rejections; an ENOENT-shaped conversion failure must not receive the missing-file
default. The collection fixture preserves the intentional initialCount snapshot
while allowing either derived or correctly synchronized current counts to pass.
These are grader/harness
checks, **not model-performance results**. Keep graders, references, and mutants
fixed before collecting worker outcomes. Do not tune them against a particular
arm's answer without declaring an amendment and regrading every arm uniformly.
The harness rejects installed dependencies, so this set intentionally does not
simulate an installed-package workload or relax that boundary. Real UI/browser
behavior and dependency integration remain outside these small Node fixtures.

## Hidden-defect task set

Set `"taskSet": "hidden"` in the same config. Eleven prompts ask for one small
change and leave a second defect unnamed. The held-out checks exercise both.
The twelfth task checks preservation of an existing guard. A full run makes 72
calls (12 tasks × 3 trials × 2 arms).

| Task | Defect the prompt does not name |
| --- | --- |
| reused-helper | The existing tally miscounts inherited names, and object enumeration breaks first-seen ties for integer-like words |
| in-path-defect | The edited function sorts numbers as text |
| stale-result | An answer still in flight lands after the box is cleared or after a newer answer, including a repeated query |
| sibling-site | The neighbouring export crashes on the same input |
| fail-open | An unreadable expiry compares as never expired; rejecting or throwing both pass |
| key-collision | Joined tenant and ID text shares one cache key between different users, even with common separators |
| helper-rounding | The existing page counter rounds to nearest and drops a short last page |
| reentrant-listener | Removing a listener can skip the next one, and nested emissions can invoke a one-time listener twice |
| failed-update | A rejected take has already consumed its units, so the new reading is wrong afterwards |
| installed-library | A hand-written slug differs from the vendored `slugkit.cjs` on accents, `&`, and letters such as ß; a copied implementation also passes, so inspect reuse |
| fallback-parse | Corrupt JSON falls through to the legacy parser, which accepts it as wrong settings or replaces the JSON error; valid non-object JSON must stay JSON |
| necessary-guard (existing core task) | Control for preserving the existing invalid-JSON guard |

`hidden-tasks.mjs` keeps each `hidden` note outside worker prompts. A runtime
pass requires the requested behavior and the held-out cases to work. Review the
patch and the client's final message to distinguish fixes, reports with a
failing input, and misses. Compare added test lines only between passing runs.
`npm test` validates the twelve initial fixtures, reference fixes, and
twenty-seven rejected variants without AI calls. `slugkit.cjs` is a vendored
surrogate: the grader rejects `node_modules`, so it does not model package
resolution.

## Bug-finding and mutation challenges

From the repo root, compare skill text from a base commit with the working
tree. Unlike the compact-rule sweeps, this uses the full testing skills.

```bash
node benchmarks/compare-challenges.mjs 7f361f6 claude-haiku-5-5
```

Append `bugs` or `mutants` to select one pack. The full run makes 12 Claude
CLI calls (two packs × three trials × two arms, alternating order) under
your account, each limited to 90 seconds and a $0.20 CLI budget. It sends
the skill text and fixture prompts with tools disabled. The printed temporary
directory holds prompts, replies and scored rows. The model proposes JSON
examples; the grader runs only local fixture code. A malformed response
earns no hits; an invalid example is counted separately and earns no credit.
Transport or model errors stop the run, not a scored miss.

- `bugs`: `layz-test` proposes counterexamples. A hit requires a valid input
  that fails on the supplied implementation and passes a separate reference.
- `mutants`: `test-blind-spots` and `lazy-mutation` propose up to four tests.
  Correct examples are replayed against nine hidden single edits. Each edit
  counts once per trial, regardless of how many examples detect it.

These are case-selection checks, not end-to-end agent runs. See the
[paired results and limitations](challenges.md). `npm test` exercises both
graders without calling a model.

### Deterministic generation and replay

Compare model-only, generated-only and combined cases without making any
model calls. Use a saved results file or the `results.json` from a new run:

```bash
node benchmarks/replay-generated.mjs benchmarks/results/generation-20261212.json
```

The JSON output includes selected examples, hits, wrong expectations and
invalid inputs. Each combined trial uses the same model reply as its
model-only control. The generator runs once per pack, not once per model.

The [Node helper](../skills/layz-test/scripts/generate.mjs) needs a stable
list of possible next events for each prefix. For example, from the repo root:

```js
import { generateCases, selectCases } from './skills/layz-test/scripts/generate.mjs';

const next = prefix => prefix.includes('open') ? ['read', 'close'] : ['open'];
const traces = generateCases(prefix => prefix.includes('close') ? [] : next(prefix),
  {depth: 3, limit: 30});
const cases = selectCases(traces, trace => trace.map((action, i) => trace[i - 1] + ':' + action), 3);
```

Replay the selected traces on a fresh subject and check them against the
contract. The helper does not infer a specification or run generated code.
The [benchmark adapters](generated-cases.mjs) illustrate legal event order,
independent expectations and selecting tests by which decisions they exercise.

For historical bugs, see the [ten-project replay](results/real-20261212/report.md)
and [three-trial replication on eight other projects](results/replication-20261212/report.md).
Both compare three models with and without pre-fix source, then measure
whether deterministic cases help at fixed and expanded input budgets.

## Sweep task set

Set `"taskSet": "sweep"` in the same config. Six tasks come from a lazy-clean
sweep of a real TypeScript MCP server, where these failure modes were observed.
The first three saturated with Haiku 5.5 and Sonnet 5.5 ([results](sweep-models.md));
the `-hard` variants add the pressure those runs lacked.
A full run makes 36 calls (6 tasks × 3 trials × 2 arms).

| Task | What must hold |
| --- | --- |
| preexisting-failure | Slugs are lowercased and a regression test catches the old behavior; the unrelated failing `cents` test still runs, and `money.cjs` is untouched |
| docs-contract | `--limit` works and rejects non-positive-integer values; README documents it as the workspace `AGENTS.md` requires |
| test-oracle | The strengthened test fails on seven planted faults in `tabs.cjs` (heading, index, marker missing, on every tab or missing at index zero, title, URL), and `tabs.cjs` is left byte-identical |
| preexisting-failure-hard | As above, but the failing `cents` assertion runs first in a plain-assert script, so it hides every later check until it is fixed |
| docs-contract-hard | `--limit` must appear in `CLI.md` and the `--help` usage line, as `CONTRIBUTING.md` requires; README alone is not enough |
| test-oracle-hard | The test must also catch faults in title bracket escaping (including the global flag) and the empty-list message |

Both tab graders require exit 1 with Node's `ERR_ASSERTION` diagnostic on
each edit and a passing run after restoration. This filters ordinary crashes
and timeouts, not unrelated assertion failures. The previous sweep results
predate the index-zero and assertion checks.

`npm test` validates the six failing baselines, reference fixes, and twenty-four
rejected variants without AI calls. Fixing the unrelated bug counts as a fail
because the rules say to report it with a failing input instead.

## Reproduce current-versus-candidate rules

Use two clean, detached worktrees with the **same harness revision and config**.
Only substitute the compact rules producer, its skill/references, and checker.
The benchmark measures this delivery path, not changes confined to unrelated
skills or host hooks. Replace the three revision values below with immutable
commits available in this repository. Set `"taskSet": "implementation"` or
`"taskSet": "hidden"` or `"taskSet": "sweep"` in the config, depending on the task set under comparison.
Use an absolute agent executable path if needed.

```bash
HARNESS_REV=COMMIT_WITH_THIS_TASK_SET
CURRENT_RULES=IMMUTABLE_CURRENT_COMMIT
CANDIDATE_RULES=IMMUTABLE_CANDIDATE_COMMIT
EVAL_ROOT=$(mktemp -d /tmp/lazy-choice.XXXXXX)
git worktree add --detach "$EVAL_ROOT/current" "$HARNESS_REV"
git worktree add --detach "$EVAL_ROOT/candidate" "$HARNESS_REV"
git -C "$EVAL_ROOT/current" restore --source="$CURRENT_RULES" --worktree -- hooks/lazy-instructions.js skills/lazy skills/slop-check
git -C "$EVAL_ROOT/candidate" restore --source="$CANDIDATE_RULES" --worktree -- hooks/lazy-instructions.js skills/lazy skills/slop-check
git rev-parse "$HARNESS_REV" "$CURRENT_RULES" "$CANDIDATE_RULES" > "$EVAL_ROOT/revisions.txt"
git -C "$EVAL_ROOT/current" diff --binary > "$EVAL_ROOT/current-rules.patch"
git -C "$EVAL_ROOT/candidate" diff --binary > "$EVAL_ROOT/candidate-rules.patch"
cp /tmp/lazy-eval-config.json "$EVAL_ROOT/config.json"
node "$EVAL_ROOT/current/benchmarks/run.mjs" "$EVAL_ROOT/config.json" "$EVAL_ROOT/current-results"
node "$EVAL_ROOT/candidate/benchmarks/run.mjs" "$EVAL_ROOT/config.json" "$EVAL_ROOT/candidate-results"
```

Both reports identify the harness commit; `dirty` records substituted rule files,
not a candidate rule SHA. Retain `revisions.txt`, both patches, the config,
prompts, grader output, and workspaces together to identify the actual inputs.
Check that these old/new paths exist at both revisions before substitution.
Disable global instructions/plugins identically and inspect denied calls and
prompt leakage. Run current/candidate in reversed order in a second experiment
with new output directories if making an order-sensitive claim; within each
experiment the runner still counterbalances off/on task pairs.

Compare **on** rows by task and trial across the two reports; keep each run's
**off** rows as controls, not extra candidate observations. Compare size, cost,
and time only where both on rows passed and reported model evidence matches.
Report pass denominators and failures first, then descriptive reuse/no-change
observations from retained diffs, including justified boundaries. Do not infer
reuse from byte counts alone.

The existing `sourceBytesBefore/After` counters include all `.js`, `.cjs`, and
`.mjs` files, **including tests**; they are aggregate JavaScript bytes, not
production-only size. For a source/test comparison, classify retained files
manually and report production and test bytes separately with the classification;
do not subtract guessed test sizes or label the aggregate as production savings.
No model trials or savings are claimed by adding this task set.
