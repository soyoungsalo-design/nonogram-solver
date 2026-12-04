# Nonogram solver — make.fun entry

Solves the 10 puzzles of `nonogram-solver-01-run-20261202` in one run.

## How it works

1. **Exact line solving** to a fixed point: for each row/column, a forward/backward
   DP over block placements finds the cells forced in every consistent placement.
2. **Depth-first search** on whole lines: at each step, pick the row/column with the
   fewest consistent placements (2–12), try each placement, propagate again.
3. **Deterministic work budgets** (line solves / DFS nodes, never the wall clock),
   scaled per puzzle size, so two executions write identical bytes. A puzzle that
   exhausts its budget is answered with its best partial grid (format-valid, 0 for
   that instance) instead of breaking the run.

## Run

Node 22: `node /bot/main.ts` — reads `/input/<id>/puzzle.txt`
(`MAKEFUN_INPUT_DIR`), writes `/output/<id>/solution.txt` (`MAKEFUN_OUTPUT_DIR`).
No dependencies, no network, no clock reads.

## Local practice grade (kit checker)

- **5/10 solved, score 500,000** (i001–i004, i006), ~21s total, ≤512 MB.
- House baseline (line-guess 1.0.0): 2/10, score 200,000 — this entry beats it.
