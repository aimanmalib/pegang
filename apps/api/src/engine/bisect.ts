// Binary searches over block numbers (PRD 4.4.2, K6: bisection over archive reads, not a full log scan).

/** Smallest block in [lo, hi] where pred is true; pred must be monotone (false…false true…true). */
export async function firstTrue(lo: bigint, hi: bigint, pred: (block: bigint) => Promise<boolean>): Promise<bigint> {
  while (lo < hi) {
    const mid = lo + (hi - lo) / 2n;
    if (await pred(mid)) hi = mid;
    else lo = mid + 1n;
  }
  return lo;
}

export interface ChangePoint<V> {
  block: bigint;
  before: V;
  after: V;
}

/**
 * Every block in (lo, hi] where valueAt(block) differs from valueAt(block - 1).
 * Recursive bisection: equal values at both ends of a range mean no change inside it (PRD 4.4.2).
 * Values are memoised, so each block is read at most once.
 */
export async function changePoints<V>(
  lo: bigint,
  hi: bigint,
  valueAt: (block: bigint) => Promise<V>,
  same: (a: V, b: V) => boolean = (a, b) => a === b,
): Promise<ChangePoint<V>[]> {
  const memo = new Map<bigint, Promise<V>>();
  const at = (b: bigint): Promise<V> => {
    let v = memo.get(b);
    if (!v) {
      v = valueAt(b);
      memo.set(b, v);
    }
    return v;
  };
  const out: ChangePoint<V>[] = [];
  async function walk(a: bigint, b: bigint): Promise<void> {
    if (b <= a) return;
    const [va, vb] = [await at(a), await at(b)];
    if (same(va, vb)) return;
    if (b === a + 1n) {
      out.push({ block: b, before: va, after: vb });
      return;
    }
    const mid = a + (b - a) / 2n;
    await walk(a, mid);
    await walk(mid, b);
  }
  await walk(lo, hi);
  return out;
}
