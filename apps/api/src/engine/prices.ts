// Prices (PRD 4.4.4, K7). Reference = Coinbase nav_price (tokens table). Pool = GeckoTerminal public tokens/multi API,
// at most `maxPerCall` addresses per request and `maxCalls` requests per cycle. HTTP 403/429 keeps the last values,
// marks them stale and pauses calls to that host for `stopAfterRefusalS` (house rule D11). No pool maths, no key.
import type { Db } from "./db.js";
import type { Hex } from "./types.js";

export type HttpGet = (url: string) => Promise<{ status: number; body: unknown }>;

export interface PriceLimits {
  maxPerCall: number;
  maxCalls: number;
  stopAfterRefusalS: number;
}

export interface PoolTick {
  token: Hex;
  /** Unix seconds. */
  ts: number;
  poolPrice: number;
  reserveUsd: number | null;
  volume24h: number | null;
}

export const PRICE_SCHEMA = `
CREATE TABLE IF NOT EXISTS pool_ticks (
  address TEXT NOT NULL,
  ts INTEGER NOT NULL,
  pool_price REAL NOT NULL,
  reserve_usd REAL,
  volume_24h REAL,
  PRIMARY KEY (address, ts)
);
CREATE TABLE IF NOT EXISTS nav_ticks (
  address TEXT NOT NULL,
  ts INTEGER NOT NULL,
  nav_price REAL NOT NULL,
  nav_updated_at TEXT,
  PRIMARY KEY (address, ts)
);
CREATE TABLE IF NOT EXISTS price_status (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  stale INTEGER NOT NULL,
  last_ok_at INTEGER,
  paused_until INTEGER
);
`;

const num = (v: unknown): number | null => {
  const n = typeof v === "string" || typeof v === "number" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Picks pool ticks out of a GeckoTerminal tokens/multi body. Tokens without a usable price are skipped. */
export function parseMulti(body: unknown, ts: number): PoolTick[] {
  const data = (body as { data?: unknown[] } | null)?.data;
  if (!Array.isArray(data)) throw new Error("geckoterminal: body has no data array");
  const out: PoolTick[] = [];
  for (const item of data) {
    const a = (item as { attributes?: Record<string, unknown> }).attributes ?? {};
    const price = num(a.price_usd);
    if (typeof a.address !== "string" || price === null || price <= 0) continue;
    out.push({
      token: a.address.toLowerCase() as Hex,
      ts,
      poolPrice: price,
      reserveUsd: num(a.total_reserve_in_usd),
      volume24h: num((a.volume_usd as Record<string, unknown> | undefined)?.h24),
    });
  }
  return out;
}

interface Status {
  stale: number;
  last_ok_at: number | null;
  paused_until: number | null;
}

function status(db: Db): Status {
  return (db.prepare("SELECT stale, last_ok_at, paused_until FROM price_status WHERE id = 1").get() as Status | undefined) ?? {
    stale: 1,
    last_ok_at: null,
    paused_until: null,
  };
}

function setStatus(db: Db, s: Status): void {
  db.prepare(
    `INSERT INTO price_status (id, stale, last_ok_at, paused_until) VALUES (1, @stale, @last_ok_at, @paused_until)
     ON CONFLICT(id) DO UPDATE SET stale=excluded.stale, last_ok_at=excluded.last_ok_at, paused_until=excluded.paused_until`,
  ).run(s);
}

export interface PriceCycle {
  calls: number;
  ticks: number;
  stale: boolean;
  /** Tokens left out because the cycle reached maxCalls. */
  skipped: number;
}

/** One price cycle for `tokens` at unix time `now`. */
export async function pollPrices(db: Db, get: HttpGet, api: string, tokens: Hex[], l: PriceLimits, now: number): Promise<PriceCycle> {
  const s = status(db);
  if (s.paused_until !== null && now < s.paused_until) {
    setStatus(db, { ...s, stale: 1 });
    return { calls: 0, ticks: 0, stale: true, skipped: tokens.length };
  }
  const per = Math.max(1, Math.min(l.maxPerCall, 30));
  const batches: Hex[][] = [];
  for (let i = 0; i < tokens.length; i += per) batches.push(tokens.slice(i, i + per));
  const used = batches.slice(0, l.maxCalls);
  const insert = db.prepare("INSERT OR REPLACE INTO pool_ticks VALUES (?, ?, ?, ?, ?)");
  // The reference price in effect at each pool tick, so the weekly report can compute past gaps (PRD 4.6.4).
  const nav = db.prepare(
    `INSERT OR REPLACE INTO nav_ticks SELECT lower(address), ?, nav_price, nav_price_updated_at FROM tokens
     WHERE lower(address) = ? AND nav_price IS NOT NULL AND nav_price > 0`,
  );
  let calls = 0;
  let ticks = 0;
  for (const batch of used) {
    calls += 1;
    const res = await get(`${api}/networks/base/tokens/multi/${batch.join(",")}`);
    if (res.status === 403 || res.status === 429) {
      setStatus(db, { stale: 1, last_ok_at: s.last_ok_at, paused_until: now + l.stopAfterRefusalS });
      return { calls, ticks, stale: true, skipped: tokens.length };
    }
    if (res.status !== 200) {
      setStatus(db, { ...s, stale: 1 });
      return { calls, ticks, stale: true, skipped: tokens.length };
    }
    const rows = parseMulti(res.body, now);
    db.transaction(() =>
      rows.forEach((t) => {
        insert.run(t.token, t.ts, t.poolPrice, t.reserveUsd, t.volume24h);
        nav.run(t.ts, t.token);
      }),
    )();
    ticks += rows.length;
  }
  setStatus(db, { stale: 0, last_ok_at: now, paused_until: null });
  const skipped = tokens.length - used.flat().length;
  return { calls, ticks, stale: false, skipped };
}

export interface PriceView {
  token: Hex;
  /** Coinbase reference price and its timestamp (null when the API gives none). */
  nav: { price: number; updatedAt: string | null } | null;
  /** Latest pool tick; `stale` when the last cycle could not refresh it. */
  pool: { price: number; ts: number; reserveUsd: number | null; volume24h: number | null; stale: boolean } | null;
  /** pool / nav - 1, only when both exist. */
  gap: number | null;
}

export function priceView(db: Db, token: Hex): PriceView {
  const t = token.toLowerCase() as Hex;
  const nav = db.prepare("SELECT nav_price, nav_price_updated_at FROM tokens WHERE address = ?").get(t) as
    | { nav_price: number | null; nav_price_updated_at: string | null }
    | undefined;
  const tick = db
    .prepare("SELECT ts, pool_price, reserve_usd, volume_24h FROM pool_ticks WHERE address = ? ORDER BY ts DESC LIMIT 1")
    .get(t) as { ts: number; pool_price: number; reserve_usd: number | null; volume_24h: number | null } | undefined;
  const navView = nav?.nav_price ? { price: nav.nav_price, updatedAt: nav.nav_price_updated_at } : null;
  const pool = tick
    ? { price: tick.pool_price, ts: tick.ts, reserveUsd: tick.reserve_usd, volume24h: tick.volume_24h, stale: status(db).stale === 1 }
    : null;
  return { token: t, nav: navView, pool, gap: navView && pool ? pool.price / navView.price - 1 : null };
}
