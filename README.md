# Nonogram solver

Deterministic nonogram solver for make.fun's "Build the best nonogram solver,
2 December 2026" bounty. Pure Node.js, no dependencies, no network, no clock.

## Method

- **Line solving**: exact forward/backward dynamic programming over block
  placements, with difference arrays for forced-filled cells. Only dirty
  lines are re-solved (lines intersecting a changed cell).
- **Probing**: at a stuck node, every unknown cell is tried both ways with
  dirty propagation; a value that contradicts is ruled out, cells both
  trials agree on are kept. Repeated to a fixed point.
- **Search**: depth-first search over single cells (filled first),
  branching on the most constrained line's first unknown cell, with probing
  at every node.
- **Budget**: work is capped by counting line solves (150,000 per puzzle,
  450,000 for the whole set) — never the wall clock, so two runs write
  byte-identical outputs. A puzzle that exhausts its budget is still
  answered in the required format (unknown cells as `.`).

## Score (practice set, official grade-local)

600,000 / 1,000,000 — puzzles i001–i006 solved, i007–i010 (60–70 a side)
unsolved within budget. House baseline line-guess 1.0.0 scores 200,000.
Two executions: 16.2 s / 16.0 s of the 60 s wall, reproduced byte for byte.

## Run

```sh
MAKEFUN_INPUT_DIR=<input> MAKEFUN_OUTPUT_DIR=<output> node main.ts
```

Reads `<input>/<id>/puzzle.txt`, writes `<output>/<id>/solution.txt`
(`#` filled, `.` empty, one line per row).

## License

MIT. See LICENSE.
