// Prices (PRD 4.4.4, K7). Reference = Coinbase nav_price (tokens table). Pool = GeckoTerminal public tokens/multi API,
// at most `maxPerCall` addresses per request and `maxCalls` requests per cycle, chosen by the rotation (ADR 0055).
// HTTP 403/429 keeps the last values, marks them stale and pauses calls to that host for `stopAfterRefusalS` (house
// rule D11); while paused the `onchainTopN` largest pools are read on chain instead. No key. Every tick has a source.
import type { Db } from "./db.js";
import { readPoolPrices, type OnchainPriceConfig } from "./prices-onchain.js";
import { isoOf, priceStaleAfterS } from "./price-age.js";
import { planCycle, recordAttempt, topPools, type PoolInfo } from "./prices-rotation.js";
import type { Hex } from "./types.js";

export type HttpGet = (url: string) => Promise<{ status: number; body: unknown }>;

export interface PriceLimits {
  maxPerCall: number;
  maxCalls: number;
  stopAfterRefusalS: number;
  onchainTopN: number;
  discoveryIntervalS: number;
}

export type PriceSource = "gecko" | "onchain";

export interface PoolTick {
  token: Hex;
  /** Unix seconds. */
  ts: number;
  poolPrice: number;
  reserveUsd: number | null;
  volume24h: number | null;
  /** Top pool GeckoTerminal names for the token (needs include=top_pools). */
  pool?: PoolInfo | null;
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

type Rel = { data?: { id?: unknown } | { id?: unknown }[] | null };
const relId = (r: Rel | undefined, i = 0): string | null => {
  const d = Array.isArray(r?.data) ? r?.data[i] : r?.data;
  return typeof d?.id === "string" ? d.id : null;
};
/** GeckoTerminal ids are "<network>_<address>". */
const idAddress = (id: string | null): Hex | null => {
  const m = id?.match(/_(0x[0-9a-fA-F]{40})$/);
  return m ? (m[1]!.toLowerCase() as Hex) : null;
};

/** The top pool of `token` from the included pools, quoted against the other side of the pair. */
function topPool(item: { relationships?: Record<string, Rel> }, included: Map<string, Record<string, Rel>>, token: Hex): PoolInfo | null {
  const id = relId(item.relationships?.top_pools);
  const rel = id ? included.get(id) : undefined;
  const pool = idAddress(id);
  const dex = relId(rel?.dex);
  const base = idAddress(relId(rel?.base_token));
  const quote = idAddress(relId(rel?.quote_token));
  if (!pool || !dex || !base || !quote) return null;
  return { pool, dex, quote: base === token ? quote : base };
}

/** Picks pool ticks out of a GeckoTerminal tokens/multi body. Tokens without a usable price are skipped. */
export function parseMulti(body: unknown, ts: number): PoolTick[] {
  const data = (body as { data?: unknown[] } | null)?.data;
  if (!Array.isArray(data)) throw new Error("geckoterminal: body has no data array");
  const inc = (body as { included?: unknown[] }).included;
  const included = new Map<string, Record<string, Rel>>();
  for (const p of Array.isArray(inc) ? inc : []) {
    const q = p as { id?: unknown; relationships?: Record<string, Rel> };
    if (typeof q.id === "string" && q.relationships) included.set(q.id, q.relationships);
  }
  const out: PoolTick[] = [];
  for (const item of data) {
    const a = (item as { attributes?: Record<string, unknown> }).attributes ?? {};
    const price = num(a.price_usd);
    if (typeof a.address !== "string" || price === null || price <= 0) continue;
    const token = a.address.toLowerCase() as Hex;
    out.push({
      token,
      pool: topPool(item as { relationships?: Record<string, Rel> }, included, token),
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
  /** Monitored tokens not refreshed this cycle. */
  skipped: number;
  /** "rotate" (tokens with a pool), "discover" (tokens with none yet) or "paused" (host refused earlier). */
  mode: "rotate" | "discover" | "paused";
  /** Ticks read on chain this cycle. */
  onchain: number;
  onchainError?: string;
}

function tickWriter(db: Db) {
  const insert = db.prepare("INSERT OR REPLACE INTO pool_ticks (address, ts, pool_price, reserve_usd, volume_24h) VALUES (?, ?, ?, ?, ?)");
  const src = db.prepare("INSERT OR REPLACE INTO pool_tick_source (address, ts, source) VALUES (?, ?, ?)");
  // The reference price in effect at each pool tick, so the weekly report can compute past gaps (PRD 4.6.4).
  const nav = db.prepare(
    `INSERT OR REPLACE INTO nav_ticks SELECT lower(address), ?, nav_price, nav_price_updated_at FROM tokens
     WHERE lower(address) = ? AND nav_price IS NOT NULL AND nav_price > 0`,
  );
  return (rows: PoolTick[], source: PriceSource) =>
    db.transaction(() =>
      rows.forEach((t) => {
        insert.run(t.token, t.ts, t.poolPrice, t.reserveUsd, t.volume24h);
        src.run(t.token, t.ts, source);
        nav.run(t.ts, t.token);
      }),
    )();
}

/** Reads the largest pools on chain; a failed read is reported, never thrown, so the cycle still logs. */
async function onchainFallback(db: Db, chain: OnchainPriceConfig | undefined, n: number, now: number): Promise<{ ticks: number; error?: string }> {
  if (!chain || n <= 0) return { ticks: 0 };
  try {
    const read = await readPoolPrices(chain, topPools(db, n));
    tickWriter(db)(
      read.map((r) => ({ token: r.token, ts: now, poolPrice: r.price, reserveUsd: null, volume24h: null })),
      "onchain",
    );
    return { ticks: read.length };
  } catch (e) {
    return { ticks: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

/** One price cycle over the monitored `tokens` at unix time `now`. `chain` enables the on-chain fallback. */
export async function pollPrices(
  db: Db,
  get: HttpGet,
  api: string,
  tokens: Hex[],
  l: PriceLimits,
  now: number,
  chain?: OnchainPriceConfig,
): Promise<PriceCycle> {
  const s = status(db);
  const refused = async (calls: number, ticks: number, mode: PriceCycle["mode"]): Promise<PriceCycle> => {
    const oc = await onchainFallback(db, chain, l.onchainTopN, now);
    const out: PriceCycle = { calls, ticks: ticks + oc.ticks, stale: true, skipped: Math.max(0, tokens.length - ticks - oc.ticks), mode, onchain: oc.ticks };
    return oc.error ? { ...out, onchainError: oc.error } : out;
  };
  if (s.paused_until !== null && now < s.paused_until) {
    setStatus(db, { ...s, stale: 1 });
    return refused(0, 0, "paused");
  }
  const per = Math.max(1, Math.min(l.maxPerCall, 30));
  const plan = planCycle(db, tokens, per * Math.max(0, l.maxCalls), l.discoveryIntervalS, now);
  const write = tickWriter(db);
  let calls = 0;
  let ticks = 0;
  for (let i = 0; i < plan.tokens.length; i += per) {
    const batch = plan.tokens.slice(i, i + per);
    calls += 1;
    const res = await get(`${api}/networks/base/tokens/multi/${batch.join(",")}?include=top_pools`);
    if (res.status === 403 || res.status === 429) {
      setStatus(db, { stale: 1, last_ok_at: s.last_ok_at, paused_until: now + l.stopAfterRefusalS });
      return refused(calls, ticks, plan.mode);
    }
    if (res.status !== 200) {
      setStatus(db, { ...s, stale: 1 });
      return { calls, ticks, stale: true, skipped: tokens.length - ticks, mode: plan.mode, onchain: 0 };
    }
    const rows = parseMulti(res.body, now);
    write(rows, "gecko");
    recordAttempt(db, batch, now, new Map(rows.map((r) => [r.token, { pool: r.pool ?? null, reserveUsd: r.reserveUsd }])));
    ticks += rows.length;
  }
  setStatus(db, { stale: 0, last_ok_at: now, paused_until: null });
  return { calls, ticks, stale: false, skipped: tokens.length - ticks, mode: plan.mode, onchain: 0 };
}

export interface PriceView {
  token: Hex;
  /** Coinbase reference price and its timestamp (null when the API gives none). */
  nav: { price: number; updatedAt: string | null } | null;
  /**
   * Latest pool tick. `asOf` is the tick time (ISO). `stale`: when the caller passes the current time, the tick is older
   * than limits.json engine.price_stale_after_s; without it, the last cycle could not refresh prices (engine use).
   */
  pool: { price: number; ts: number; asOf: string; reserveUsd: number | null; volume24h: number | null; stale: boolean; source: PriceSource } | null;
  /** pool / nav - 1, only when both exist. */
  gap: number | null;
}

/** `nowS` (unix seconds) turns on the age check; `staleAfterS` defaults to limits.json. */
export function priceView(db: Db, token: Hex, nowS?: number, staleAfterS?: number): PriceView {
  const t = token.toLowerCase() as Hex;
  const nav = db.prepare("SELECT nav_price, nav_price_updated_at FROM tokens WHERE address = ?").get(t) as
    | { nav_price: number | null; nav_price_updated_at: string | null }
    | undefined;
  const tick = db
    .prepare(
      `SELECT p.ts, p.pool_price, p.reserve_usd, p.volume_24h, s.source FROM pool_ticks p
       LEFT JOIN pool_tick_source s ON s.address = p.address AND s.ts = p.ts WHERE p.address = ? ORDER BY p.ts DESC LIMIT 1`,
    )
    .get(t) as { ts: number; pool_price: number; reserve_usd: number | null; volume_24h: number | null; source: string | null } | undefined;
  const navView = nav?.nav_price ? { price: nav.nav_price, updatedAt: nav.nav_price_updated_at } : null;
  const pool = tick
    ? {
        price: tick.pool_price,
        ts: tick.ts,
        asOf: isoOf(tick.ts),
        reserveUsd: tick.reserve_usd,
        volume24h: tick.volume_24h,
        // With the clock, age decides: a refused GeckoTerminal call no longer means old prices (the on-chain fallback, ADR 0055).
        stale: nowS === undefined ? status(db).stale === 1 : nowS - tick.ts > (staleAfterS ?? priceStaleAfterS()),
        source: (tick.source === "onchain" ? "onchain" : "gecko") as PriceSource,
      }
    : null;
  return { token: t, nav: navView, pool, gap: navView && pool ? pool.price / navView.price - 1 : null };
}
