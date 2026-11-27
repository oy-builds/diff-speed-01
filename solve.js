// A faster drop-in for makefun-diff 1.0.0.
//
// run(input) returns, for { old, new }, exactly the patch string makefun-diff
// 1.0.0 returns: the same lines, the same greedy Myers edit script (deletion
// preferred when a deletion and an insertion reach the same point, no edge
// pruning, every equal run followed to its end), the same hunks (3 context
// lines, runs at most 6 kept lines apart share a hunk, deletions before
// insertions, "%" after a line with no trailing newline) and the same header.
//
// Speed comes from running the search with no object allocation in its hot
// loop: the V table of every edit depth is kept as Int32Arrays holding
// old-positions + 1 (0 for "no path", so a fresh array needs no filling),
// each row is walked with running read and write pointers, and the exact
// script is walked back out of the table afterwards. Lines stay strings;
// the search only ever compares them for equality.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * The band the greedy search stays in: the path's diagonal k = x - y lives
 * near the net length difference (new runs ~300 lines longer than old, so k
 * drifts to about -300) and wanders a few hundred either side of it. On 100
 * fresh cases drawn by the kit's own generator the path's k stayed inside
 * [-540, +58]. The band is set far outside that, [-1024, +256], and a path
 * that comes within 128 of either edge is not trusted: the search is then
 * redone with no band at all. A band that never binds changes nothing: every
 * V value the path reads is the unbanded value, so the script is identical.
 */
const K_LO = 1024;
const K_HI = 256;
const EDGE = 128;

/** Cut a text into lines, each keeping its "\n"; the last line may lack one. */
function tokenize(text) {
  const lines = [];
  const len = text.length;
  let start = 0;
  while (start < len) {
    const nl = text.indexOf('\n', start);
    if (nl === -1) {
      lines.push(text.slice(start));
      break;
    }
    lines.push(text.slice(start, nl + 1));
    start = nl + 1;
  }
  return lines;
}

/**
 * The edit script of A[a0..a1] into B[b0..b1] as runs [kind, count] in order
 * (kind 0 kept, 1 deleted, 2 inserted): the greedy Myers search of the
 * reference, replayed on the line strings. V[d] is the row of furthest old
 * positions reached with d edits, stored + 1, indexed by diagonal k at
 * k + off(d) + 2 (two padding slots each side hold 0 for "no path"), where
 * off(d) is min(d, K_LO) in the band and d without it. Returns { runs,
 * edge, failed }: edge when the path came too close to the band's edge,
 * failed when the banded search never reached both ends.
 */
function editRuns(A, a0, a1, B, b0, b1, band) {
  const n = a1 - a0;
  const m = b1 - b0;
  if (n === 0 && m === 0) return { runs: [], edge: false, failed: false };
  const V = [];
  // d = 0: the snake from (0, 0) over every line equal in both.
  let x = 0;
  while (x < n && x < m && A[a0 + x] === B[b0 + x]) x++;
  const row0 = new Int32Array(5);
  row0[2] = x + 1;
  V.push(row0);
  if (x === n && x === m) return { runs: [[KEEP, n]], edge: false, failed: false };

  let D = -1;
  let kFinal = 0;
  for (let d = 1; d <= n + m; d++) {
    const lo = band ? -Math.min(d, K_LO) : -d;
    const hi = band ? Math.min(d, K_HI) : d;
    const off = band ? Math.min(d, K_LO) : d;
    const prevOff = band ? Math.min(d - 1, K_LO) : d - 1;
    const row = new Int32Array(hi - lo + 5);
    const prev = V[d - 1];
    let ks = lo;
    if (((d - ks) & 1) !== 0) ks++;
    let ke = hi;
    if (((d - ke) & 1) !== 0) ke--;
    let w = ks + off + 2;
    let done = false;
    for (let k = ks; k <= ke; k += 2) {
      const down = prev[k + prevOff + 1];
      const right = prev[k + prevOff + 3];
      const canRemove = down !== 0 && down <= n;
      const canAdd = right !== 0 && right - k <= m + 1;
      if (canRemove || canAdd) {
        // The deletion's reach against the insertion's; the deletion wins ties.
        const byDel = canRemove ? down - 1 : -2;
        const byIns = canAdd ? right - 2 : -2;
        let s;
        if (byDel >= byIns) s = down + 1;
        else s = right;
        let xx = s - 1;
        let yy = xx - k;
        while (xx < n && yy < m && A[a0 + xx] === B[b0 + yy]) {
          xx++;
          yy++;
        }
        row[w] = xx + 1;
        if (xx >= n && yy >= m) {
          D = d;
          kFinal = k;
          done = true;
          break;
        }
      }
      w += 2;
    }
    V.push(row);
    if (done) break;
  }
  if (D === -1) return { runs: [], edge: false, failed: true };

  // Walk the script back out of the V rows, newest step first.
  const rev = [];
  let k = kFinal;
  let xx = V[D][kFinal + (band ? Math.min(D, K_LO) : D) + 2] - 1;
  let minK = k;
  let maxK = k;
  for (let d = D; d >= 1; d--) {
    if (k < minK) minK = k;
    if (k > maxK) maxK = k;
    const prev = V[d - 1];
    const prevOff = band ? Math.min(d - 1, K_LO) : d - 1;
    const down = prev[k + prevOff + 1];
    const right = prev[k + prevOff + 3];
    const canRemove = down !== 0 && down <= n;
    const canAdd = right !== 0 && right - k <= m + 1;
    const byDel = canRemove ? down - 1 : -2;
    const byIns = canAdd ? right - 2 : -2;
    if (byDel >= byIns) {
      const snake = xx - down;
      if (snake > 0) rev.push([KEEP, snake]);
      rev.push([DELETE, 1]);
      xx = down - 1;
      k = k - 1;
    } else {
      const snake = xx - right + 1;
      if (snake > 0) rev.push([KEEP, snake]);
      rev.push([INSERT, 1]);
      xx = right - 1;
      k = k + 1;
    }
  }
  if (xx > 0) rev.push([KEEP, xx]);
  rev.reverse();
  // Merge runs of one kind that the zero-length snakes between them hid.
  const runs = [];
  for (const [kind, count] of rev) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  }
  const edge = band && (minK <= -K_LO + EDGE || maxK >= K_HI - EDGE);
  return { runs, edge, failed: false };
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  // The banded search first; when it fails or its path came too close to
  // the band's edge, the same search with no band, which is exact.
  let mid = editRuns(a, prefix, n - suffix, b, prefix, m - suffix, true);
  if (mid.edge || mid.failed) mid = editRuns(a, prefix, n - suffix, b, prefix, m - suffix, false);
  runs.push(...mid.runs);
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between two kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const [kind, count] of runs) {
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 6 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = first.o - 3 > 0 ? first.o - 3 : 0;
    const newStart = first.p - (first.o - oldStart);
    const after = n - (last.o + last.dels) < 3 ? n - (last.o + last.dels) : 3;
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) {
        const line = a[at];
        if (line.endsWith('\n')) out.push('=', line);
        else out.push('=', line, '\n%\n');
      }
      for (let i = 0; i < c.dels; i++) {
        const line = a[c.o + i];
        if (line.endsWith('\n')) out.push('-', line);
        else out.push('-', line, '\n%\n');
      }
      for (let i = 0; i < c.ins; i++) {
        const line = b[c.p + i];
        if (line.endsWith('\n')) out.push('+', line);
        else out.push('+', line, '\n%\n');
      }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) {
      const line = a[at];
      if (line.endsWith('\n')) out.push('=', line);
      else out.push('=', line, '\n%\n');
    }
  }
  return out.join('');
}
