// Holder count per token from the GeckoTerminal public token info API (PRD 4.8 club page: the denominator for the share
// of holders with a pass). One request per token at most every limits.json club.holders_cache_s; HTTP 403/429 pauses
// the host for club.holders_stop_after_refusal_s and keeps the last answer (house rule D11). No key, no scraping.
import type { HttpGet } from "../engine/prices.js";
import type { Hex } from "../engine/types.js";

export interface HolderCount {
  count: number;
  /** GeckoTerminal's own last_updated for the count (ISO time), when given. */
  updatedAt: string | null;
  /** Unix seconds when Pegang fetched it. */
  fetchedAt: number;
}

export interface HolderLimits {
  holders_cache_s: number;
  holders_stop_after_refusal_s: number;
}

/** Picks holders.count and holders.last_updated out of a token info body; null when there is no usable count. */
export function parseHolders(body: unknown, fetchedAt: number): HolderCount | null {
  const a = (body as { data?: { attributes?: { holders?: { count?: unknown; last_updated?: unknown } } } } | null)?.data?.attributes;
  const count = Number(a?.holders?.count);
  if (!Number.isSafeInteger(count) || count < 0) return null;
  const updated = a?.holders?.last_updated;
  return { count, updatedAt: typeof updated === "string" ? updated : null, fetchedAt };
}

export type HolderCounts = (token: Hex) => Promise<HolderCount | null>;

export function holderCounts(get: HttpGet, api: string, l: HolderLimits, nowS: () => number = () => Math.floor(Date.now() / 1000)): HolderCounts {
  const kept = new Map<string, HolderCount>();
  const inflight = new Map<string, Promise<HolderCount | null>>();
  let pausedUntil = 0;
  const load = async (k: string): Promise<HolderCount | null> => {
    const now = nowS();
    const res = await get(`${api}/networks/base/tokens/${k}/info`).catch(() => null);
    if (res && (res.status === 403 || res.status === 429)) pausedUntil = now + l.holders_stop_after_refusal_s;
    const fresh = res?.status === 200 ? parseHolders(res.body, now) : null;
    if (fresh) kept.set(k, fresh);
    return fresh ?? kept.get(k) ?? null;
  };
  return (token) => {
    const k = token.toLowerCase();
    const hit = kept.get(k);
    const now = nowS();
    if ((hit && now - hit.fetchedAt < l.holders_cache_s) || now < pausedUntil) return Promise.resolve(hit ?? null);
    const running = inflight.get(k);
    if (running) return running;
    const p = load(k).finally(() => inflight.delete(k));
    inflight.set(k, p);
    return p;
  };
}
