// Nonogram solver for make.fun "Build the best nonogram solver, 2 December 2026".
// Plain JavaScript in a .ts file (erasable syntax only). Node stdlib only.
// Reads /input/<id>/puzzle.txt, writes /output/<id>/solution.txt ('#' filled, '.' empty).
//
// Method (standard nonogram techniques, implemented from scratch):
// - Exact line solving by forward/backward DP over block placements, with
//   difference arrays for forced-filled cells. Only dirty lines are
//   re-solved (lines intersecting a changed cell).
// - Probing: at a stuck node, every unknown cell is tried both ways with
//   dirty propagation; a value that contradicts is ruled out, cells both
//   trials agree on are kept. Repeated to a fixed point.
// - Depth-first search over single cells (filled first), branching on the
//   most constrained line's first unknown cell, with probing at every node.
// Work is capped by counting line solves (never the wall clock), so two runs
// write byte-identical outputs. A puzzle that exhausts its budget is still
// answered in the required format (unknown cells as '.'), worth 0 points.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0, FILLED = 1, EMPTY = 2;
const DEBUG = process.env.MAKEFUN_DEBUG === '1';

// Work budgets, counted in single line solves (deterministic, not clock).
const PER_PUZZLE_WORK = 150000;
const GLOBAL_WORK = 450000;

function parsePuzzle(text) {
  const lines = text.split('\n');
  const [w, h] = lines[0].trim().split(/\s+/).map(Number);
  const rows = [], cols = [];
  for (let r = 0; r < h; r++) {
    const t = (lines[1 + r] || '0').trim();
    rows.push(t === '0' ? [] : t.split(/\s+/).map(Number));
  }
  for (let c = 0; c < w; c++) {
    const t = (lines[1 + h + c] || '0').trim();
    cols.push(t === '0' ? [] : t.split(/\s+/).map(Number));
  }
  return { width: w, height: h, rows, cols };
}

// Solve one line exactly. `cells` holds UNKNOWN/FILLED/EMPTY, `clue` the block
// lengths. Writes the forced value of every cell into `out`. Returns false
// when no placement fits the known cells (contradiction).
function solveLine(cells, clue, out) {
  const n = cells.length, k = clue.length;
  const emptyCnt = new Int32Array(n + 1), fillCnt = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    emptyCnt[i + 1] = emptyCnt[i] + (cells[i] === EMPTY ? 1 : 0);
    fillCnt[i + 1] = fillCnt[i] + (cells[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => emptyCnt[b] - emptyCnt[a] === 0;
  const noFilled = (a, b) => fillCnt[b] - fillCnt[a] === 0;
  // fwd[j*(n+1)+i]: first j blocks fit in cells [0..i).
  const W1 = n + 1;
  const fwd = new Uint8Array((k + 1) * W1);
  for (let i = 0; i <= n; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    for (let i = 1; i <= n; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && cells[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && cells[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + n] !== 1) return false;
  // bwd[j*(n+2)+i]: blocks j..k-1 fit in cells [i..n).
  const W2 = n + 2;
  const bwd = new Uint8Array((k + 1) * W2);
  for (let i = 0; i <= n; i++) bwd[k * W2 + i] = noFilled(i, n) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    for (let i = n - 1; i >= 0; i--) {
      let ok = cells[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= n && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < n && cells[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }
  const canEmpty = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    if (cells[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) { canEmpty[c] = 1; break; }
    }
  }
  const fillMark = new Int32Array(n + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= n; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && cells[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < n && cells[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < n; c++) {
    run += fillMark[c];
    const f = run > 0, e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

function lineClue(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) { out.push(run); run = 0; }
  }
  if (run > 0) out.push(run);
  return out;
}

function verify(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) {
    if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), puzzle.rows[y])) return false;
  }
  for (let x = 0; x < W; x++) {
    const col = new Int8Array(H);
    for (let y = 0; y < H; y++) col[y] = grid[y * W + x];
    if (!same(lineClue(col), puzzle.cols[x])) return false;
  }
  return true;
}

// Line solving to a fixed point on `grid` (changed in place), re-solving only
// the dirty lines. ctx carries scratch buffers and the work budget; when the
// budget is spent, ctx.out is set and 'stuck' is returned.
function lineSolve(puzzle, grid, ctx, rowDirty, colDirty) {
  const { width: W, height: H } = puzzle;
  for (let more = true; more;) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) { ctx.rowBuf[x] = grid[y * W + x]; if (ctx.rowBuf[x] === UNKNOWN) unknown++; }
      if (unknown === 0) continue;
      if (++ctx.work > ctx.cap || ++ctx.global.n > ctx.global.cap) { ctx.out = true; return { status: 'stuck' }; }
      if (!solveLine(ctx.rowBuf, puzzle.rows[y], ctx.rowOut)) return { status: 'contradiction' };
      for (let x = 0; x < W; x++) {
        if (ctx.rowOut[x] !== ctx.rowBuf[x]) { grid[y * W + x] = ctx.rowOut[x]; colDirty[x] = 1; more = true; }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) { ctx.colBuf[y] = grid[y * W + x]; if (ctx.colBuf[y] === UNKNOWN) unknown++; }
      if (unknown === 0) continue;
      if (++ctx.work > ctx.cap || ++ctx.global.n > ctx.global.cap) { ctx.out = true; return { status: 'stuck' }; }
      if (!solveLine(ctx.colBuf, puzzle.cols[x], ctx.colOut)) return { status: 'contradiction' };
      for (let y = 0; y < H; y++) {
        if (ctx.colOut[y] !== ctx.colBuf[y]) { grid[y * W + x] = ctx.colOut[y]; rowDirty[y] = 1; more = true; }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return { status: 'stuck' };
  return { status: verify(puzzle, grid) ? 'solved' : 'contradiction' };
}

function allDirty(puzzle) {
  return {
    rows: new Uint8Array(puzzle.height).fill(1),
    cols: new Uint8Array(puzzle.width).fill(1),
  };
}

// Line solving with one cell set, on a copy, propagating only from that cell.
function trial(puzzle, grid, cell, value, ctx) {
  const g = grid.slice();
  g[cell] = value;
  const dr = new Uint8Array(puzzle.height), dc = new Uint8Array(puzzle.width);
  dr[(cell / puzzle.width) | 0] = 1;
  dc[cell % puzzle.width] = 1;
  const r = lineSolve(puzzle, g, ctx, dr, dc);
  return { grid: g, status: r.status };
}

// Probing on `grid` (changed in place): line solving, then each unknown cell
// tried filled and empty; a value that contradicts is ruled out, cells both
// trials agree on are kept; repeats until a full pass moves nothing.
function probe(puzzle, grid, ctx) {
  let d = allDirty(puzzle);
  let r = lineSolve(puzzle, grid, ctx, d.rows, d.cols);
  if (r.status !== 'stuck' || ctx.out) return r;
  for (let moved = true; moved;) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const a = trial(puzzle, grid, cell, FILLED, ctx);
      if (a.status === 'solved') { grid.set(a.grid); return { status: 'solved' }; }
      if (ctx.out) return { status: 'stuck' };
      const b = trial(puzzle, grid, cell, EMPTY, ctx);
      if (ctx.out) return { status: 'stuck' };
      if (b.status === 'solved' && a.status === 'contradiction') { grid.set(b.grid); return { status: 'solved' }; }
      if (a.status === 'contradiction' && b.status === 'contradiction') return { status: 'contradiction' };
      let changed = false;
      if (a.status === 'contradiction') { grid.set(b.grid); changed = true; }
      else if (b.status === 'contradiction') { grid.set(a.grid); changed = true; }
      else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) { grid[i] = a.grid[i]; changed = true; }
        }
        if (changed) {
          d = allDirty(puzzle);
          const rr = lineSolve(puzzle, grid, ctx, d.rows, d.cols);
          if (rr.status !== 'stuck' || ctx.out) return rr;
        }
      }
      if (changed) moved = true;
    }
  }
  return { status: 'stuck' };
}

// First unknown cell of the row/column with the fewest unknown cells.
function branchCell(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  let best = -1, bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0, first = -1;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
    if (n > 0 && n < bestCount) { bestCount = n; best = first; }
  }
  for (let x = 0; x < W; x++) {
    let n = 0, first = -1;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
    if (n > 0 && n < bestCount) { bestCount = n; best = first; }
  }
  return best;
}

let nodes = 0;
function search(puzzle, ctx) {
  const grid = new Int8Array(puzzle.width * puzzle.height);
  return visit(grid);
  function visit(g) {
    nodes++;
    if (ctx.out) return null;
    const r = probe(puzzle, g, ctx);
    if (ctx.out) return null;
    if (r.status === 'contradiction') return null;
    if (r.status === 'solved') return g;
    const cell = branchCell(puzzle, g);
    for (const v of [FILLED, EMPTY]) {
      const ng = g.slice();
      ng[cell] = v;
      const res = visit(ng);
      if (res) return res;
      if (ctx.out) return null;
    }
    return null;
  }
}

function gridText(grid, puzzle) {
  const { width: w, height: h } = puzzle;
  const lines = [];
  for (let r = 0; r < h; r++) {
    let s = '';
    for (let c = 0; c < w; c++) s += grid[r * w + c] === FILLED ? '#' : '.';
    lines.push(s);
  }
  return lines.join('\n') + '\n';
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const global = { n: 0, cap: GLOBAL_WORK };
const stats = [];
for (const id of readdirSync(I).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  nodes = 0;
  const ctx = {
    work: 0, cap: PER_PUZZLE_WORK, global, out: false,
    rowBuf: new Int8Array(puzzle.width), rowOut: new Int8Array(puzzle.width),
    colBuf: new Int8Array(puzzle.height), colOut: new Int8Array(puzzle.height),
  };
  const grid = new Int8Array(puzzle.width * puzzle.height);
  const solved = search(puzzle, ctx);
  const out = solved ? solved : grid; // unsolved: partial grid, unknowns as '.'
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(out, puzzle));
  stats.push(`${id}: ${solved ? 'solved' : 'UNSOLVED'} nodes=${nodes} work=${ctx.work} global=${global.n}${ctx.out ? ' BUDGET-OUT' : ''}`);
}
if (DEBUG) console.error(stats.join('\n'));
