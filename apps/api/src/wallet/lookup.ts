// Wallet lookup limits (PRD 4.4.6): `perMinute` lookups per client IP per minute, and one computed position per wallet
// per `cacheS` seconds (concurrent lookups of the same wallet share one computation). Values come from limits.json.
import type { Hex } from "../engine/types.js";

export interface LookupLimits {
  per_ip_per_minute: number;
  cache_s: number;
}

export type LookupResult<T> = { status: "ok"; value: T; cached: boolean } | { status: "limited"; retryAfterS: number };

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

export function walletLookup<T>(limits: LookupLimits, compute: (wallet: Hex) => Promise<T>, nowMs: () => number = Date.now) {
  const allow = minuteLimiter(limits.per_ip_per_minute, nowMs);
  const cache = new Map<string, { at: number; value: Promise<T> }>();
  return async (ip: string, wallet: Hex): Promise<LookupResult<T>> => {
    const gate = allow(ip);
    if (!gate.ok) return { status: "limited", retryAfterS: gate.retryAfterS };
    const key = wallet.toLowerCase();
    const now = nowMs();
    for (const [k, c] of cache) if (now - c.at >= limits.cache_s * 1000) cache.delete(k);
    const hit = cache.get(key);
    if (hit) return { status: "ok", value: await hit.value, cached: true };
    const value = compute(key as Hex);
    cache.set(key, { at: now, value });
    try {
      return { status: "ok", value: await value, cached: false };
    } catch (e) {
      cache.delete(key);
      throw e;
    }
  };
}
