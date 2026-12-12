# Historical regressions · 12 December 2026

**Pre-fix source helped all three models.** With three inputs per project, Astra and Gemini tied at 9/10, Opus scored 8/10. Without source all three reproduced the same six bugs. These are known historical bugs, not newly discovered issues or planted mutants.

## Does generation help?

Each count is distinct projects out of ten. Compare **3** to **2+1** at the same execution budget: replace the third model choice with the first deterministic case. **3+3** instead adds all three generated cases, doubling the budget. The model outputs are reused, not rerolled.

| Respondent | Context | First only | 3 | 2+1 | 3+3 |
|---|---|---:|---:|---:|---:|
| Opus 5.5 | Contract | 4 | 6 | 6 | 9 |
| GPT-6.3 Astra | Contract | 5 | 6 | 5 | 9 |
| Gemini 4 Neon | Contract | 6 | 6 | 6 | 9 |
| Opus 5.5 | With source | 5 | 8 | 8 | 9 |
| GPT-6.3 Astra | With source | 8 | 9 | 9 | 10 |
| Gemini 4 Neon | With source | 8 | 9 | 9 | 9 |
| Generator | Domains | 3 | 7 | – | – |

- **Fixed budget:** no improvement from replacing the last input. Contract-only Astra lost J because its localhost case was third. The first generated cases hit only A, C and F, already covered by every model's first two.
- **Extra executions:** with source, generation added E for Astra, I for Opus and nothing for Gemini. Without source it supplied E, G and I for all three. This does not isolate a generation effect from the extra chances.
- **Exploratory pairing:** taking just the first source-visible choice from each of Astra and Gemini covered 10/10. Astra supplied F and H; Gemini supplied E and G. The other two pairs each covered 8/10. This is post hoc and uses two model calls, not evidence that the pairing will always win.

## Which input exposed each bug?

Cells give the first successful rank (1–3), or – for no hit. O/A/G = Opus, Astra, Gemini. Links point to the upstream fixes.

| ID | Project | Check | Blind O | A | G | Source O | A | G | Gen |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| A | [uint8array-extras](https://github.com/sindresorhus/uint8array-extras/commit/79401bc6053d6dfeede44f9bde03a4b7821f1489) | First byte match agrees with Buffer.indexOf | 1 | 1 | 1 | 1 | 1 | 1 | 1 |
| B | [indent-string](https://github.com/sindresorhus/indent-string/commit/55fb1b1da3a8f5d2cabf5de01f75a3e8f983fcb3) | Prefix logical lines without splitting CRLF | 2 | 1 | 1 | 1 | 1 | 1 | 2 |
| C | [escape-goat](https://github.com/sindresorhus/escape-goat/commit/0cb65f7ae5b8d8a264172e2e7859a4e1c71c37c1) | HTML escape / unescape is identity | 3 | 1 | 1 | 1 | 1 | 1 | 1 |
| D | [pretty-bytes](https://github.com/sindresorhus/pretty-bytes/commit/059c979e92cd24fa5836ef8eb8a07006700ab53a) | Promote rounded SI values to the next unit | 1 | 1 | 1 | 1 | 1 | 1 | – |
| E | [round-to](https://github.com/sindresorhus/round-to/commit/1fee72851238fd9cda1bb95a73100bae4f48bb93) | Round down at the requested decimal precision | – | – | – | 2 | – | 1 | 2 |
| F | [flat](https://github.com/hughsk/flat/commit/2ac1b4dbbee9146ab8754c31a5ccae757d824c8e) | Recover JSON values and key order | 1 | 1 | 1 | 2 | 1 | 2 | 1 |
| G | [camelcase](https://github.com/sindresorhus/camelcase/commit/3433c2958339b2ec3bd0f07bac7a32df5aa75b8f) | No digits: toggling capitalization after numbers has no effect | – | – | – | 2 | 2 | 1 | 3 |
| H | [d3-array](https://github.com/d3/d3-array/commit/24c015e4d894ee44af6cf6a2cc9e300b1885b0d9) | Expanded interval contains both endpoints | – | – | – | – | 1 | – | – |
| I | [decamelize](https://github.com/sindresorhus/decamelize/commit/0eb37b4e285727dfc93f375e8416775f4aa26f1d) | Canonically equivalent identifiers split consistently | – | – | – | – | 1 | 1 | 2 |
| J | [normalize-url](https://github.com/sindresorhus/normalize-url/commit/ef8df19efb52c353f539ec899e2a5f989d3c6726) | Normalize to HTTP(S) without an explicit port | 1 | 3 | 1 | 1 | 1 | 1 | – |

For H, Astra's `[0.12, 0.35000000000000003, 23]` returned `[0.12, 0.35]` before the fix, losing the upper endpoint, and `[0.12, 0.36]` after it. Different but still enclosing intervals do not count. For E, Gemini's `[100000000000000.75, 0]` rounded up before the fix and down after. A changed answer that still fails the decimal floor check is not a hit.

## Method and limits

- One fresh response per model per condition, three ranked JSON inputs per project: 180 model inputs plus 30 deterministic inputs. Requested high effort for all three; recorded model IDs: `claude-opus-5-5`, `gpt-6.3-astra`, `gemini-4-neon-high`. Scores measure **input selection**, not writing assertions, diagnosing bugs, full skill execution or false positives on clean projects.
- The [contract-only prompt](prompt.txt) prohibited tools. The source round supplied the same contracts with only pre-fix code, not patches, tests or past answers. The read-only pack appended A–J in order: A from `export function findSequence` onward, H from `src/nice.js` then `src/ticks.js`, otherwise `index.js`. Pack SHA-256: `752bcb61f76fb6defd94348d76b376936928a75a92c5acca94323ee8750e48a2`.
- Projects were new to this benchmark, not necessarily absent from model training. They are small, hand-picked JS libraries; eight share one maintainer. The evaluator knew the fixes when choosing contracts, checks and [generator domains](cases.mjs). Generated-only results are **not a blind baseline**. Ten projects and one response per condition do not establish a general ranking.
- Each project contributes one parent/fix pair. A hit needs a changed result, the parent failing the check and the fix passing it. The grader runs a positive control on every pair and rejects two misleading differences for E and H. It uses JS numbers, Intl decimal flooring for E and within-version comparisons for G and I.

## Replay

From the repository root with Node 26.5.0 (the tested version):

```sh
node benchmarks/results/real-20261212/replay.mjs > /tmp/lazy-real-replay.json
diff -u benchmarks/results/real-20261212/observations.json /tmp/lazy-real-replay.json
```

This downloads and executes [pinned upstream files](projects.json) after checking Git blob IDs. No npm installation or model calls. An optional first argument names an offline directory of raw files keyed by blob ID. The [saved responses](inputs.json) are parsed JSON values, in rank order. [Observations](observations.json) contains the totals, deterministic inputs and each hit's input and before/after outputs. A null is a non-hit.
