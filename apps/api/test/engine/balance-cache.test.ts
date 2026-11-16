// The in-memory archive balance cache: hits within archive_cache_s, gone after it, and never more than
// archive_cache_entries entries (oldest dropped first).
import { describe, expect, it } from "vitest";
import { memoryBalanceCache } from "../../src/engine/balance-cache.js";
import type { Hex } from "../../src/engine/types.js";

const W = "0x00000000000000000000000000000000000000Cc" as Hex;
const T = "0xb200000000000000000000000000000000000a0a" as Hex;

describe("memoryBalanceCache", () => {
  it("returns a stored balance (address case ignored) until archive_cache_s has passed", () => {
    let now = 0;
    const c = memoryBalanceCache({ archive_cache_s: 10, archive_cache_entries: 5 }, () => now);
    c.set(W, T, 7n, 42n);
    expect(c.get(W.toLowerCase() as Hex, T, 7n)).toBe(42n);
    expect(c.get(W, T, 8n)).toBeUndefined();
    now = 9_999;
    expect(c.get(W, T, 7n)).toBe(42n);
    now = 10_000;
    expect(c.get(W, T, 7n)).toBeUndefined();
    expect(c.size()).toBe(0);
  });

  it("keeps at most archive_cache_entries, dropping the oldest", () => {
    const c = memoryBalanceCache({ archive_cache_s: 60, archive_cache_entries: 2 }, () => 0);
    c.set(W, T, 1n, 1n);
    c.set(W, T, 2n, 2n);
    c.set(W, T, 3n, 3n);
    expect(c.size()).toBe(2);
    expect(c.get(W, T, 1n)).toBeUndefined();
    expect(c.get(W, T, 3n)).toBe(3n);
  });
});
