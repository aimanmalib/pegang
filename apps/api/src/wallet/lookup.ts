// Wallet lookup limits (PRD 4.4.6): `perMinute` lookups per client IP per minute, and one computed position per wallet
// per `cacheS` seconds (concurrent lookups of the same wallet share one computation). Values come from limits.json.
// When the chain cannot be read (ADR 0031) the last successful position of that wallet, kept in process memory only for
// `last_good_ttl_s` (at most `last_good_entries` wallets, oldest dropped first; ADR 0019), is served marked stale; with no
// such read the answer is "unavailable" with a Retry-After of `retry_after_s`.
import type { Hex } from "../engine/types.js";

export interface LookupLimits {
  per_ip_per_minute: number;
  cache_s: number;
  last_good_ttl_s: number;
  last_good_entries: number;
  retry_after_s: number;
}

/** Marks a position served from the last good read: the block it was read at and when. */
export interface Stale {
  stale: true;
  asOfBlock: string;
  asOf: string;
}

export type LookupResult<T> =
  | { status: "ok"; value: T; cached: boolean; stale?: Stale }
  | { status: "limited"; retryAfterS: number }
  | { status: "unavailable"; retryAfterS: number };

/** Fixed one-minute windows per key; old windows are dropped as they pass. */
export function minuteLimiter(perMinute: number, nowMs: () => number) {
  const windows = new Map<string, { start: number; count: number }>();
  return (key: string): { ok: true } | { ok: false; retryAfterS: number } => {
    const now = nowMs();
    for (const [k, w] of windows) if (now - w.start >= 60_000) windows.delete(k);
    const w = windows.get(key) ?? { start: now, count: 0 };
    windows.set(key, w);
    if (w.count >= perMinute) return { ok: false, retryAfterS: Math.ceil((w.start + 60_000 - now) / 1000) };
    w.count += 1;
    return { ok: true };
  };
}

export function walletLookup<T extends { block: string }>(limits: LookupLimits, compute: (wallet: Hex) => Promise<T>, nowMs: () => number = Date.now) {
  const allow = minuteLimiter(limits.per_ip_per_minute, nowMs);
  const cache = new Map<string, { at: number; value: Promise<T> }>();
  const lastGood = new Map<string, { at: number; value: T }>();

  const remember = (key: string, value: T, at: number) => {
    lastGood.delete(key);
    lastGood.set(key, { at, value });
    while (lastGood.size > limits.last_good_entries) lastGood.delete(lastGood.keys().next().value as string);
  };
  const lastGoodOf = (key: string, now: number) => {
    for (const [k, g] of lastGood) if (now - g.at >= limits.last_good_ttl_s * 1000) lastGood.delete(k);
    return lastGood.get(key) ?? null;
  };

  return async (ip: string, wallet: Hex): Promise<LookupResult<T>> => {
    const gate = allow(ip);
    if (!gate.ok) return { status: "limited", retryAfterS: gate.retryAfterS };
    const key = wallet.toLowerCase();
    const now = nowMs();
    for (const [k, c] of cache) if (now - c.at >= limits.cache_s * 1000) cache.delete(k);
    const hit = cache.get(key);
    const value = hit ? hit.value : compute(key as Hex);
    if (!hit) cache.set(key, { at: now, value });
    try {
      const v = await value;
      if (!hit) remember(key, v, now);
      return { status: "ok", value: v, cached: Boolean(hit) };
    } catch {
      if (cache.get(key)?.value === value) cache.delete(key);
      const good = lastGoodOf(key, nowMs());
      if (good) return { status: "ok", value: good.value, cached: true, stale: { stale: true, asOfBlock: good.value.block, asOf: new Date(good.at).toISOString() } };
      return { status: "unavailable", retryAfterS: limits.retry_after_s };
    }
  };
}
