# Replication: eight more historical regressions · 12 December 2026

**Source access mattered more than model choice.** On eight new projects from eight owners, the models reproduced 46/72 project-trials from contracts and 71/72 with pre-fix code. These are repeated observations of **eight bugs**, not 72 different bugs. All were already fixed upstream.

## Did the [first run](../real-20261212/report.md) hold up?

- **Astra and Gemini tied with source.** Each reproduced every bug on its first pick in every trial. Taking one pick from each still got 24/24 but added nothing over either model alone. Opus's sole miss was a malformed answer for C in trial 3: one triple instead of three triples. We did not repair it or retry.
- **No consistent gain from swapping in a generated case.** With source the scores did not change. Without source the total rose from 46 to 48, but Gemini lost two hits. In particular, replacing its third choice dropped the equal-delimiter case in all three trials. The generator's first picks covered only E and G.
- **More tests helped when source was hidden.** Three extra generated cases took the contract total to 57/72. With source they recovered only the malformed Opus answer. Generated cases alone covered 6/8 once, missing the quantile overflow and exponent trimming. The selector covered extreme endpoints and interior probabilities separately, not together. This illustrates why single-parameter coverage can miss an interaction.

## Counts

Trials show hits out of eight with all three model inputs. Remaining columns total the three trials out of 24. **2+1** replaces the third choice with the first generated input. **3+3** doubles the input budget. Neither requires additional model calls.

| Model | Context | Trials | First | All 3 | 2+1 | 3+3 |
|---|---|---|---:|---:|---:|---:|
| Opus 5.5 | Contract | 4, 3, 4 | 4 | 11 | 12 | 18 |
| GPT-6.3 Astra | Contract | 6, 6, 6 | 12 | 18 | 21 | 21 |
| Gemini 4 Neon | Contract | 5, 6, 6 | 9 | 17 | 15 | 18 |
| Opus 5.5 | Pre-fix source | 8, 8, 7 | 23 | 23 | 23 | 24 |
| GPT-6.3 Astra | Pre-fix source | 8, 8, 8 | 24 | 24 | 24 | 24 |
| Gemini 4 Neon | Pre-fix source | 8, 8, 8 | 24 | 24 | 24 | 24 |

Per-project counts below are trials out of three, in **Opus / Astra / Gemini** order. Project links go to the upstream fixes.

| ID | Project | Regression check | Contract | Source | Generated |
|---|---|---|---|---|---|
| A | [simple-statistics/simple-statistics](https://github.com/simple-statistics/simple-statistics/commit/20c4b1246754e4e9b22568a85ff12428195bc1ac) | A finite quantile stays within the sample range | 0 / 3 / 0 | 3 / 3 / 3 | No |
| B | [davidchambers/Base64.js](https://github.com/davidchambers/Base64.js/commit/6239d3824f897f79d0ad55224ea648bd553ea2f0) | Latin-1 encoding agrees with Buffer | 3 / 3 / 3 | 3 / 3 / 3 | Yes |
| C | [juliangruber/balanced-match](https://github.com/juliangruber/balanced-match/commit/a508f2cb510d0848684caba628355852384d85be) | Equal delimiters select the first pair of positions | 3 / 3 / 3 | 2 / 3 / 3 | Yes |
| D | [d3/d3-format](https://github.com/d3/d3-format/commit/73413b9f965a1f8289ef7a7c7cb3ed6c3b435224) | Trimming the fraction preserves the exponent | 0 / 0 / 0 | 3 / 3 / 3 | No |
| E | [epoberezkin/fast-deep-equal](https://github.com/epoberezkin/fast-deep-equal/commit/787ba533350fd0620e14845b35f013253cc48e44) | Null versus object returns false instead of throwing | 1 / 0 / 2 | 3 / 3 / 3 | Yes |
| F | [vercel/ms](https://github.com/vercel/ms/commit/f0bc0a2bfa34b2f4a424afaa330fd828cbf1b5b8) | Signed duration converts to the requested milliseconds | 3 / 3 / 3 | 3 / 3 / 3 | Yes |
| G | [dtao/nearest-color](https://github.com/dtao/nearest-color/commit/ac523990f02cdd7b91fdd273b3fd634f27a1c0c5) | Reported distance equals the minimum over the palette | 1 / 3 / 3 | 3 / 3 / 3 | Yes |
| H | [mathiasbynens/punycode.js](https://github.com/mathiasbynens/punycode.js/commit/92f879680551145df9be6fdc300c21c463e0a7d2) | The email local part is unchanged | 0 / 3 / 3 | 3 / 3 / 3 | Yes |

## Design and limits

- Each model received the same [contracts](prompt.txt) in three fresh sessions per condition, with high reasoning requested. The recorded IDs are `claude-opus-5-5`, `gpt-6.3-astra` and `gemini-4-neon-high`. Requested answer order rotated ABCDEFGH, DEFGHABC, GHABCDEF. The 18 responses represent 432 input slots, not independent samples of 432 bugs. No retries or cross-session feedback.
- The only permitted tool use was reading the supplied pack. The source condition appended only pre-fix code in A–H order: complete pinned files for A–E, through `parse` for F, `nearestColor` for G and `mapDomain` plus `toASCII` for H. Source pack SHA-256: `286892be7780d60ccd045775ac82bdfd748393229ca336c0a9b7dfee0f810439`.
- One hit per project per response requires a failing check on the parent and a pass on the fix. Each pair has positive and negative controls. Only the historical exceptions for B and E count as failures by exception. A, C and H check narrow invariants, not the entire API. These are input-selection tasks with supplied checks, not end-to-end testing skill comparisons.
- No project repeats the first benchmark. The projects are small, hand-selected JavaScript functions. We cannot exclude model training exposure. The evaluator saw the fixes when designing the contracts, checks and [deterministic domains](cases.mjs). Generated cases are not a blind comparator. Source-visible scores leave little room to measure improvements or distinguish models.

## Replay

From the repository root, using Node 26.5.0 as in the study:

```sh
node benchmarks/results/replication-20261212/replay.mjs > /tmp/lazy-replication.json
diff -u benchmarks/results/replication-20261212/observations.json /tmp/lazy-replication.json
```

The [replay](replay.mjs) downloads and executes [pinned sources](projects.json) after verifying Git blob IDs. Alternatively pass a directory of raw blobs named by Git blob ID as the first argument. It uses [saved inputs](inputs.json), not model calls. In [observations](observations.json) each rank string follows A–H: 0 means no hit and 1–3 indicate the first successful choice.
