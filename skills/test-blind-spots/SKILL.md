---
name: test-blind-spots
description: Map the input, control-flow, and oracle obligations of scoped functions and report which ones existing tests leave unchecked. Use for test blind spots, happy-path bias, "what do these tests miss", or judging generated tests beyond coverage and mutation scores. Report-only; not for writing tests or routine test runs.
---

# Test Blind Spots

Coverage and mutation scores show that tests ran code, not which behaviors they
check. Generated tests favor the happy path: null, negative, and empty
arguments, catch blocks, and switch defaults are the usual misses, and returned
objects get coarse checks. Find those gaps per function. Report only; never
edit tests or production code.

## Scope and gate

Use the named functions, files, or diff. With none, use functions changed in
the working diff; if there are none, ask for a target. Read each function, its
callers and contract, and every test that calls it.

Run the scoped tests with the project's runner first. List tests that fail,
do not compile, assert nothing meaningful (`assert(true)`), or expect a result
that contradicts the contract. They earn no credit below: code a failing test
executed is not checked.

## List obligations

Derive these per function from its signature and body. Drop a category the
contract rules out, such as a type that forbids null, and say why.

**Arrange: inputs, per parameter.**
- Reference or optional: null, undefined, or missing.
- String, array, collection, or map: empty.
- Number: zero and negative.
- Boolean: both values.
- Each comparison with a literal (`x < 5`): below, at, and above it. Each
  string equality: each literal and a value matching none.

Credit a category only when a test passes that value for that parameter in a
call to the function. `f(-1, 0)` covers negative for the first parameter and
zero for the second, nothing more.

**Act: control flow.**
- Each `if`, `else if`, and ternary condition: both outcomes.
- Each switch case group and the default.
- Each catch block, which needs a real trigger such as a failing dependency.
- Each explicit throw or rejection.

**Assert: oracle.**
- Each return path: would a test fail if the value changed? Negate a boolean,
  shift a number by one, empty or suffix a string, empty a collection or give
  it one element, use the next enum value, swap null and non-null, or build the
  object with default fields.
- Each thrown error: is its type or message checked, or only that something
  threw? Expecting a supertype does not tell two error types apart.
- Returned objects need field-level checks, not only non-null or type checks.
- A check swallowed by the test's own catch earns nothing.

## Probe what reading cannot settle

When a test reaches an obligation but its oracle is unclear, mutate it in a
disposable copy: force the condition true, then false; empty the case, default,
or catch body; delete the throw; or replace the return as above. Run one
mutant at a time and record the baseline, mutant, and restored results. The
obligation is checked only when an assertion kills the mutant. A surviving
mutant, or one that only fails by an unrelated crash, is unchecked only when you
can name an input whose contract-relevant result it changes. A mutant with no
such input is equivalent: mark the obligation **not probed**, not a gap. Bound
the probes and list the ones skipped.

## Report

Per function:

| Phase | Obligation | Status | Evidence |
| --- | --- | --- | --- |

Status is **checked**, **reached, unchecked**, **unreached**, **not
applicable** (with reason), or **not probed**. Cite the test and assertion, or
the probe command and result.

Then rank the gaps by risk. For each, give the input or trigger that reaches
it and the assertion that would catch a fault. End with counts per phase and
the gate failures. These obligations are a floor, not proof of correctness;
say what they leave out. To fill gaps, hand the report to
[layz-test](../layz-test/SKILL.md).
