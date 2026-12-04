// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// One program, one run, 10 puzzles, 60s wall budget on the grader (1 CPU, 512MB).
// Strategy (own implementation, written for this entry):
//   1. Exact line solving to a fixed point (DP over block placements per line).
//   2. Depth-first search branching on a whole line: pick the row/column with the
//      fewest consistent placements, try each placement, propagate again.
//   3. All budgets are counted in work (line solves / DFS nodes), never the clock,
//      so two executions produce identical bytes (deterministic).
//   4. If a puzzle exhausts its work budget it is answered with its best partial
//      grid (unknown cells as '.'), which is format-valid and scores 0 for that
//      instance instead of breaking the whole run.
// Input:  /input/<id>/puzzle.txt  ("W H", then row clues, then column clues; "0" = empty)
// Output: /output/<id>/solution.txt ('#' filled, '.' empty, one line per row)
// Node 22 runs this as `node /bot/main.ts` (erasable TypeScript only, no deps).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---- global work counters (deterministic budget, no clock) ----
let workLines = 0; // line solves performed
let workNodes = 0; // DFS nodes visited

// ---- puzzle parsing ----
type Puzzle = { width: number; height: number; rows: number[][]; cols: number[][] };

function readPuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l: string): number[] => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

// ---- exact line solver ----
// solveLine(line, clue, out): out[i] = FILLED / EMPTY / UNKNOWN for each cell,
// or returns false when no placement of the blocks fits the known cells.
// DP: fwd[j][i] = blocks 0..j-1 fit in prefix [0,i); bwd[j][i] = blocks j..k-1 fit in [i,L).
// Scratch buffers are reused across calls.
const MAXL = 70;
const MAXK = 40;
const fwd = new Uint8Array((MAXK + 1) * (MAXL + 1));
const bwd = new Uint8Array((MAXK + 1) * (MAXL + 2));
const canEmpty = new Uint8Array(MAXL);
const fillMark = new Int32Array(MAXL + 1);

function solveLine(line: Int8Array, clue: number[], out: Int8Array): boolean {
  const L = line.length;
  const k = clue.length;
  const W1 = L + 1;
  const W2 = L + 2;
  const noEmpty = (a: number, b: number): boolean => {
    for (let i = a; i < b; i++) if (line[i] === EMPTY) return false;
    return true;
  };
  const noFilled = (a: number, b: number): boolean => {
    for (let i = a; i < b; i++) if (line[i] === FILLED) return false;
    return true;
  };
  // fwd[0][i]: no FILLED in [0,i)
  let filledSoFar = 0;
  for (let i = 0; i <= L; i++) {
    if (i > 0 && line[i - 1] === FILLED) filledSoFar++;
    fwd[i] = filledSoFar === 0 ? 1 : 0;
  }
  // Scratch buffers are reused across calls: initialise the cells the
  // recurrences read but never write (fwd[j][0], bwd[j][L] for j < k).
  for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
  for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  // bwd[k][i]: no FILLED in [i,L)
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }
  for (let c = 0; c < L; c++) {
    canEmpty[c] = 0;
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) { canEmpty[c] = 1; break; }
    }
  }
  for (let c = 0; c <= L; c++) fillMark[c] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// Count consistent placements of a line (capped at cap+1). DP over blocks.
function countPlacements(line: Int8Array, clue: number[], cap: number): number {
  const L = line.length;
  const k = clue.length;
  const dp = new Float64Array((k + 1) * (L + 1));
  const idx = (j: number, i: number): number => j * (L + 1) + i;
  for (let i = 0; i <= L; i++) {
    let ok = true;
    for (let t = 0; t < i; t++) if (line[t] === FILLED) { ok = false; break; }
    dp[idx(0, i)] = ok ? 1 : 0;
  }
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    for (let i = 0; i <= L; i++) {
      let v = 0;
      if (i > 0 && line[i - 1] !== FILLED) v += dp[idx(j, i - 1)];
      const s = i - len;
      if (s >= 0) {
        let clear = true;
        for (let t = s; t < i; t++) if (line[t] === EMPTY) { clear = false; break; }
        if (clear) {
          if (j === 1) v += dp[idx(0, s)];
          else if (s >= 1 && line[s - 1] !== FILLED) v += dp[idx(j - 1, s - 1)];
        }
      }
      dp[idx(j, i)] = v > cap ? cap + 1 : v;
    }
  }
  const r = dp[idx(k, L)];
  return r > cap ? cap + 1 : r;
}

// Enumerate all consistent placements of a line (each = Int8Array of the line).
// Caller must have checked countPlacements <= limit first. Defensive cap:
// never return more than 64 placements even if the caller miscounted.
const ENUM_CAP = 64;
function enumPlacements(line: Int8Array, clue: number[], out: Int8Array[]): void {
  const L = line.length;
  const k = clue.length;
  const cur = new Int8Array(L).fill(EMPTY);
  // lastEnd: end index (exclusive) of the block placed before this one, 0 for none.
  // Cells in [lastEnd, s) are empty in the placement, so a FILLED cell there rules
  // the placement out; cells after the last block must likewise hold no FILLED.
  const rec = (j: number, pos: number, lastEnd: number): void => {
    if (out.length >= ENUM_CAP) return;
    if (j === k) {
      for (let i = lastEnd; i < L; i++) if (line[i] === FILLED) return;
      out.push(cur.slice());
      return;
    }
    const len = clue[j];
    let minRest = 0;
    for (let t = j + 1; t < k; t++) minRest += clue[t] + 1;
    for (let s = pos; s + len + minRest <= L; s++) {
      let ok = true;
      for (let i = lastEnd; i < s; i++) if (line[i] === FILLED) { ok = false; break; }
      if (!ok) break; // a FILLED cell in the empty gap can be covered by no later block
      for (let i = s; i < s + len; i++) if (line[i] === EMPTY) { ok = false; break; }
      if (!ok) continue;
      for (let i = s; i < s + len; i++) cur[i] = FILLED;
      rec(j + 1, s + len + 1, s + len);
      for (let i = s; i < s + len; i++) cur[i] = EMPTY;
    }
  };
  rec(0, 0, 0);
}

// ---- line solving to a fixed point ----
// Returns 'solved' | 'stuck' | 'contradiction'. grid is changed in place.
function lineSolve(p: Puzzle, grid: Int8Array, dirtyRows: Uint8Array | null, dirtyCols: Uint8Array | null): string {
  const W = p.width;
  const H = p.height;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      for (let x = 0; x < W; x++) rowBuf[x] = grid[y * W + x];
      // No early skip for full lines: a dirty full line must still be checked,
      // its last cell may have been set by a column solve that broke its clue.
      workLines++;
      if (!solveLine(rowBuf, p.rows[y], rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) { grid[y * W + x] = rowOut[x]; colDirty[x] = 1; more = true; }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      for (let y = 0; y < H; y++) colBuf[y] = grid[y * W + x];
      workLines++;
      if (!solveLine(colBuf, p.cols[x], colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) { grid[y * W + x] = colOut[y]; rowDirty[y] = 1; more = true; }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(p, grid) ? 'solved' : 'contradiction';
}

function verify(p: Puzzle, grid: Int8Array): boolean {
  const W = p.width;
  const H = p.height;
  const lineClue = (get: (i: number) => number, n: number): number[] => {
    const out: number[] = [];
    let run = 0;
    for (let i = 0; i < n; i++) {
      if (get(i) === FILLED) run++;
      else if (run > 0) { out.push(run); run = 0; }
    }
    if (run > 0) out.push(run);
    return out;
  };
  const same = (a: number[], b: number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) if (!same(lineClue((x) => grid[y * W + x], W), p.rows[y])) return false;
  for (let x = 0; x < W; x++) if (!same(lineClue((y) => grid[y * W + x], H), p.cols[x])) return false;
  return true;
}

// ---- DFS: branch on the line with the fewest placements ----
const PLACEMENT_CAP = 12;

function solvePuzzle(p: Puzzle, lineBudget: number, nodeBudget: number): { grid: Int8Array; solved: boolean } {
  const W = p.width;
  const H = p.height;
  const startLines = workLines;
  const startNodes = workNodes;
  let best = new Int8Array(W * H);
  let bestKnown = -1;

  const dfs = (grid: Int8Array, dirtyRows: Uint8Array | null, dirtyCols: Uint8Array | null): Int8Array | null => {
    workNodes++;
    if (workLines - startLines > lineBudget || workNodes - startNodes > nodeBudget) return null;
    const status = lineSolve(p, grid, dirtyRows, dirtyCols);
    if (status === 'contradiction') return null;
    if (status === 'solved') return grid;
    let known = 0;
    for (let i = 0; i < grid.length; i++) if (grid[i] !== UNKNOWN) known++;
    if (known > bestKnown) { bestKnown = known; best = grid.slice(); }
    if (workLines - startLines > lineBudget || workNodes - startNodes > nodeBudget) return null;

    // Branch-line candidates: the lines with the fewest unknown cells (cheap
    // proxy for fewest placements); count placements only for the best few.
    const lineBuf = new Int8Array(Math.max(W, H));
    type Cand = { kind: number; idx: number; unk: number };
    const cands: Cand[] = [];
    const scan = (kind: number, idx: number, n: number): void => {
      let unk = 0;
      for (let i = 0; i < n; i++) { const v = kind === 0 ? grid[idx * W + i] : grid[i * W + idx]; if (v === UNKNOWN) unk++; }
      if (unk === 0) return;
      cands.push({ kind, idx, unk });
    };
    for (let y = 0; y < H; y++) scan(0, y, W);
    for (let x = 0; x < W; x++) scan(1, x, H);
    if (cands.length === 0) return null;
    cands.sort((a, b) => a.unk - b.unk || a.kind - b.kind || a.idx - b.idx);
    const shortlist = cands.slice(0, 6);
    let bestKind = -1;
    let bestIdx = -1;
    let bestPlacements = PLACEMENT_CAP + 1;
    let bestUnk = Infinity;
    for (const c of shortlist) {
      const n = c.kind === 0 ? W : H;
      const clue = c.kind === 0 ? p.rows[c.idx] : p.cols[c.idx];
      for (let i = 0; i < n; i++) lineBuf[i] = c.kind === 0 ? grid[c.idx * W + i] : grid[i * W + c.idx];
      const cnt = countPlacements(lineBuf.subarray(0, n), clue, PLACEMENT_CAP);
      // countPlacements caps at PLACEMENT_CAP+1, meaning "more than the cap":
      // never enumerate such a line (that is what OOMs the search).
      if (cnt < 2 || cnt > PLACEMENT_CAP) continue;
      if (cnt < bestPlacements || (cnt === bestPlacements && c.unk < bestUnk)) {
        bestPlacements = cnt; bestUnk = c.unk; bestKind = c.kind; bestIdx = c.idx;
      }
    }
    // No shortlisted line has a small placement count: branch on a single cell
    // of the most constrained line instead.
    if (bestKind < 0) {
      const c = cands[0];
      const n = c.kind === 0 ? W : H;
      let cell = -1;
      for (let i = 0; i < n; i++) {
        const v = c.kind === 0 ? grid[c.idx * W + i] : grid[i * W + c.idx];
        if (v === UNKNOWN) { cell = i; break; }
      }
      const pos = c.kind === 0 ? c.idx * W + cell : cell * W + c.idx;
      for (const v of [FILLED, EMPTY]) {
        // Fresh dirty arrays per branch: lineSolve consumes them in place.
        const dr = new Uint8Array(H);
        const dc = new Uint8Array(W);
        dr[c.kind === 0 ? c.idx : cell] = 1;
        dc[c.kind === 0 ? cell : c.idx] = 1;
        const g = grid.slice();
        g[pos] = v;
        const r = dfs(g, dr, dc);
        if (r) return r;
        if (workLines - startLines > lineBudget || workNodes - startNodes > nodeBudget) return null;
      }
      return null;
    }

    const n = bestKind === 0 ? W : H;
    const clue = bestKind === 0 ? p.rows[bestIdx] : p.cols[bestIdx];
    for (let i = 0; i < n; i++) lineBuf[i] = bestKind === 0 ? grid[bestIdx * W + i] : grid[i * W + bestIdx];
    const line = lineBuf.slice(0, n);
    const placements: Int8Array[] = [];
    enumPlacements(line, clue, placements);
    for (const pl of placements) {
      const g = grid.slice();
      const dr = new Uint8Array(H);
      const dc = new Uint8Array(W);
      if (bestKind === 0) {
        dr[bestIdx] = 1;
        for (let i = 0; i < n; i++) { if (pl[i] !== g[bestIdx * W + i]) { g[bestIdx * W + i] = pl[i]; dc[i] = 1; } }
      } else {
        dc[bestIdx] = 1;
        for (let i = 0; i < n; i++) { if (pl[i] !== g[i * W + bestIdx]) { g[i * W + bestIdx] = pl[i]; dr[i] = 1; } }
      }
      const r = dfs(g, dr, dc);
      if (r) return r;
      if (workLines - startLines > lineBudget || workNodes - startNodes > nodeBudget) return null;
    }
    return null;
  };

  const solved = dfs(new Int8Array(W * H), null, null);
  if (solved) return { grid: solved, solved: true };
  lineSolve(p, best, null, null);
  return { grid: best, solved: false };
}

function gridText(p: Puzzle, grid: Int8Array): string {
  const out: string[] = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) row += grid[y * p.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

// ---- main: one run over all instances, deterministic order, work budgets ----
// Per-puzzle budgets scale with size; total work is capped so the run stays well
// inside 60s even on a slower grader machine. Budgets are in work units, not time.
const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const ids = readdirSync(INPUT).sort();
for (const id of ids) {
  const p = readPuzzle(readFileSync(join(INPUT, id, 'puzzle.txt'), 'utf8'));
  const cells = p.width * p.height;
  const lineBudget = 8000 + 25 * cells;
  const nodeBudget = 3000 + cells;
  const { grid } = solvePuzzle(p, lineBudget, nodeBudget);
  mkdirSync(join(OUTPUT, id), { recursive: true });
  writeFileSync(join(OUTPUT, id, 'solution.txt'), gridText(p, grid));
}
