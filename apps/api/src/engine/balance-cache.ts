// Archive balances read for a wallet lookup, held in process memory only: an entry lives at most archive_cache_s seconds, at most
// archive_cache_entries are kept (oldest dropped first), and nothing is written to disk, so no lasting record of looked-up wallets
// exists (ADR 0019). Both limits come from limits.json lookup.
import type { Hex } from "./types.js";

export interface BalanceCache {
  get(wallet: Hex, token: Hex, block: bigint): bigint | undefined;
  set(wallet: Hex, token: Hex, block: bigint, raw: bigint): void;
  size(): number;
}

export interface BalanceCacheLimits {
  archive_cache_s: number;
  archive_cache_entries: number;
}

export function memoryBalanceCache(limits: BalanceCacheLimits, nowMs: () => number = Date.now): BalanceCache {
  const entries = new Map<string, { at: number; raw: bigint }>();
  const key = (w: Hex, t: Hex, b: bigint) => `${w.toLowerCase()}:${t.toLowerCase()}:${b}`;
  const sweep = () => {
    const now = nowMs();
    for (const [k, e] of entries) if (now - e.at >= limits.archive_cache_s * 1000) entries.delete(k);
  };
  return {
    get(w, t, b) {
      sweep();
      return entries.get(key(w, t, b))?.raw;
    },
    set(w, t, b, raw) {
      sweep();
      entries.delete(key(w, t, b));
      entries.set(key(w, t, b), { at: nowMs(), raw });
      while (entries.size > limits.archive_cache_entries) entries.delete(entries.keys().next().value as string);
    },
    size: () => (sweep(), entries.size),
  };
}
