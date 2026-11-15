// Classifies a multiplier change (PRD 4.4.3): a small increase is a distribution (counted as a dividend);
// a larger increase or any decrease is a ratio change (shown, never counted, no receipt).
import type { ChangeKind } from "./types.js";

const PPM = 1_000_000n;

export function classifyChange(before: bigint, after: bigint, dividendLikeMaxPct: number): ChangeKind {
  if (before <= 0n || after <= before) return "ratio";
  // Integer comparison in parts per million: (after - before) / before <= pct / 100.
  const limitPpm = BigInt(Math.round(dividendLikeMaxPct * 10_000));
  return (after - before) * PPM <= before * limitPpm ? "distribution" : "ratio";
}
