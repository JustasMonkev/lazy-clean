# Testing skills: paired case selection, 2026-12-12

The final comparison tied on both tasks. Neither version found more distinct
bugs or killed more distinct mutants. These are repeated trials on the same
fixtures, not 12 different bugs or 27 different faults.

| Final pack | Base, by trial | Revised, by trial | Base total | Revised total |
| --- | --- | --- | --- | --- |
| Reproduced defects | 4, 3, 3 | 3, 3, 4 | 10/12 | 10/12 |
| Mutants caught | 8, 8, 8 | 8, 8, 8 | 24/27 | 24/27 |

Both arms produced two invalid bug examples, no wrong in-domain expectations,
and no false alarms on the correct pagination control. Both found the same
four bugs at least once. The CLI reported $0.0118 for the final base arm and
$0.0131 for the candidate. These tiny runs do not establish a cost trend.

## What got through

- The search display must ignore a late reply even when two queries have the
  same text. Issuing "a" twice and completing request 0 should leave the
  display blank. In four of six final runs the model proposed completing a
  request that was never issued. Those inputs were rejected, not credited.
- Both arms missed the same retry fault in every trial. Reserve one unit
  with ID "" twice. The second call should report a repeat with three units
  remaining, not spend a second unit. The reference test in
  [the grader tests](../tests/challenges.test.mjs) catches it. A passing
  example with a normal ID does not cover reuse of an empty ID.

## Method and limits

[Run instructions](README.md#bug-finding-and-mutation-challenges) ·
[Scored rows, proposed examples and prompt hashes](results/challenges-20261212.json)

Base `7f361f6`, working-tree candidate, Node 26.5.0, Claude Code 2.1.346,
`claude-haiku-5-5`, safe mode, no tools. The model saw contracts and function
bodies, not grader oracles or edits. The harness executed examples, not
model-generated code. It tested selection, not delegation, patch isolation,
trace shrinking or the model's ability to repair a failed example after feedback.

The mode and patch examples reduce historical fixes (`a381d94`, `e1648a8`,
`6f62e7e`). Quota and search adapt the repository's hidden tasks. These
are small reproductions, not runs against the original applications. The
reservation function is synthetic. All nine mutations have distinguishing
tests, and the grader checks full results including intermediate responses.

A pilot scored 8/12 vs 11/12 on bugs and 23/27 vs 24/27 on mutations.
One malformed baseline JSON answer lost an entire bug trial. A baseline
mutation example mixed a string quantity into a numeric sequence and earned
no credit. The pilot alone would give a misleading impression of improvement.
Before the final comparison we restored the existing generated-case rule and
clarified trace validity and boundary reuse. Both arms were rerun on the same
fixtures, so the final round is a follow-up, not unseen validation. The two
rounds comprise 24 scored calls. An earlier setup attempt stopped on an
invalid example before scoring; the grader now records invalid cases.

## Deterministic generation follow-up

We made 12 fresh calls using the same two prompts per pack as the final
round above. All four prompt hashes matched. Each reply was scored twice:
once as returned and once combined with deterministic cases. The new
generator instructions were not in the model prompts. The measurement is
of executable generation, not a change to the wording.

| Prompt | Bug reproductions, model → combined | Mutations, model → combined |
| --- | --- | --- |
| Revised testing skills | 11/12 → 12/12 | 24/27 → 27/27 |
| Base skills | 10/12 → 12/12 | 23/27 → 27/27 |

The generator alone reproduced **3 of 4** defects and caught **9 of 9**
mutants in one deterministic run. It missed the patch-header confusion:
ordinary increment and decrement text didn't resemble a pair of Git headers.
The model supplied that case. Across the six fresh bug replies, generation
replaced three impossible search traces with two equal queries followed by
completion of the first request. The model already found all four defects
at least once. The gain was repeatability, not discovery of a fifth defect.
The empty-ID retry mutant escaped every model-only suite and none of the
combined suites. There were no false positives on the pagination control.
The 12 model calls cost $0.0230 as reported by the CLI.

[Fresh replies](results/generation-20261212.json) ·
[Offline replay command](README.md#deterministic-generation-and-replay)

Replaying the previous final replies also gave 12/12 and 27/27 for both
combined arms, versus 10/12 and 24/27 for both original arms. No previously
detected fault was lost on either set of replies.

### What the comparison measures

- The generator uses hand-written domains and contract models. It orders
  traces shortest first and selects for new input classes and transitions.
  For bugs, it uses one legal model proposal per subject if available,
  otherwise one generated case. It reports generated differences only.
  The grader checks those expectations separately.
- For reservations, 14 actions produce 2,954 candidate traces up to depth
  three. Model cases with valid inputs and matching expected results enter
  the pool first. Selection uses the contract model, not mutation outcomes,
  and keeps up to four tests, the original submission budget. More local
  computation and contract-authoring effort are not included in CLI cost.
- During development an earlier selector lost a retry case because it
  treated two different IDs as one sequence. Another counted fractional
  requests even after capacity ran out. The final selector tracks transitions
  per ID and credits a fraction only when it fits. These fixtures informed
  development; the scores are regression evidence, not an unseen evaluation
  or a claim about arbitrary generated code.
