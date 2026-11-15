// Binary searches over block numbers using archive eth_call reads.

/** Smallest block in [lo, hi] where pred(block) is true; pred must be monotone (false…false true…true). */
export async function firstTrue(lo, hi, pred) {
  let steps = 0;
  while (lo < hi) {
    const mid = lo + (hi - lo) / 2n;
    steps += 1;
    if (await pred(mid)) hi = mid;
    else lo = mid + 1n;
  }
  return { block: lo, steps };
}
