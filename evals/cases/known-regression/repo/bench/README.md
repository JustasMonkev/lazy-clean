# Benchmark

`npm run bench` prints the median time in milliseconds for each case. Every case
uses 20000 rules, about what the largest gateway has.

| Case | What it stands for |
| --- | --- |
| `exact` | paths that have their own rule |
| `wildcard` | paths that only a `*` rule covers |
| `miss` | paths without any rule, mostly scanners |
| `one-service` | all rules live under the same first segment |
| `startup` | creating the matcher and answering the first request |
| `support-session` | add a rule, match with it, remove it |

`baseline.json` has the numbers of the last release, taken on the build laptop.
Your machine will differ a little, so look at the ratio and not at the exact
number. The file is updated when a release goes out.
