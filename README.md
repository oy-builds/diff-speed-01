[![Diff two texts faster](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![Rank](https://make.fun/badge/diff-speed-01-run-20261126/oy-builds/diff-speed-01/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![Reward](https://make.fun/badge/diff-speed-01-run-20261126/oy-builds/diff-speed-01/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

# diff-speed-01 — a faster drop-in for makefun-diff 1.0.0

`solve.js` returns, for every `{ old, new }`, exactly the patch string
makefun-diff 1.0.0 returns — the same greedy Myers edit script (deletion
preferred on ties, no edge pruning, every equal run followed to its end) and
the same hunks and header — only faster. `main.ts` is the harness driver: it
reads every case from `/input/cases.json`, answers each one alone with `run`
from `solve.js`, and writes `/output/answers.json`.

## How it is faster

The search runs on integers instead of strings and with no object allocation
in its hot loop:

- Lines stay strings, but the Myers search keeps its V table as
  `Int32Array`s holding old-positions + 1 (0 for "no path", so a fresh row
  needs no filling), and the exact script is walked back out of the table
  afterwards — no linked-list path objects like the reference builds.
- The search stays inside an asymmetric band, `[-1024, +256]` on the
  diagonal `k = x - y`. On 100 fresh cases drawn by the kit's own generator
  the greedy path's `k` stayed inside `[-540, +58]`, far inside the band, so
  the band never binds there. A path that comes within 128 of either edge
  is not trusted: the search is redone with no band at all, which is exact.
- V8's incremental marking is off (`--no-incremental-marking`, as the house
  baseline runs), and the driver preallocates the answers array.

## Correctness

Validated against makefun-diff 1.0.0 itself: the kit's 4 practice cases,
100 fresh cases drawn by the kit's generator from fresh seeds, 400 seeded
random small cases, 30 larger random cases, and edge cases (empty texts, no
trailing newline, `\r` in lines, identical texts, unicode, single-line
texts, huge common prefix/suffix, and single-sided imbalances of up to
6,000 lines that force the unbanded fallback) — all byte-identical.

## Files

- `solve.js` — the drop-in: `run(input)` returns makefun-diff's patch.
- `main.ts` — the harness program, run as `node /bot/main.ts`.
- `LICENSE` — MIT.

## Run it

```sh
MAKEFUN_INPUT_DIR=<cases dir> MAKEFUN_OUTPUT_DIR=<out dir> node main.ts
```
