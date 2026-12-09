// Which tokens a price cycle asks GeckoTerminal for (ADR 0055). Tokens with a pool rotate: oldest attempt first, then the
// largest reserve, so none waits more than ceil(pooled / tokens per cycle) cycles. Tokens with no pool yet are asked for
// once per discovery interval (and every cycle while no token has a pool), so new pools are still found.
// New tables only: pool_ticks keeps its five-column layout, so the previous image still runs after a rollback.
import type { Db } from "./db.js";
import type { PoolRef } from "./prices-onchain.js";
import type { Hex } from "./types.js";

export const ROTATION_SCHEMA = `
CREATE TABLE IF NOT EXISTS price_rotation (
  address TEXT PRIMARY KEY,
  attempted_at INTEGER,
  pool TEXT,
  dex TEXT,
  quote TEXT,
  reserve_usd REAL
);
CREATE TABLE IF NOT EXISTS pool_tick_source (
  address TEXT NOT NULL,
  ts INTEGER NOT NULL,
  source TEXT NOT NULL,
  PRIMARY KEY (address, ts)
);
CREATE TABLE IF NOT EXISTS price_meta (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
`;

export interface PoolInfo {
  pool: Hex;
  dex: string;
  quote: Hex;
}

export interface CyclePlan {
  mode: "rotate" | "discover";
  tokens: Hex[];
}

interface Row {
  address: Hex;
  attempted_at: number | null;
  reserve: number | null;
}

/** Splits `monitored` into pooled (a recorded pool or any pool tick) and the rest, each in asking order. */
function lists(db: Db, monitored: Hex[]): { pooled: Row[]; bare: Row[] } {
  const rows = db
    .prepare(
      `SELECT m.value AS address, r.attempted_at, r.pool,
        coalesce(r.reserve_usd, (SELECT reserve_usd FROM pool_ticks p WHERE p.address = m.value ORDER BY ts DESC LIMIT 1)) AS reserve,
        EXISTS (SELECT 1 FROM pool_ticks p WHERE p.address = m.value) AS ticked
       FROM json_each(?) m LEFT JOIN price_rotation r ON r.address = m.value`,
    )
    .all(JSON.stringify(monitored)) as (Row & { pool: string | null; ticked: number })[];
  const order = (a: Row, b: Row) => (a.attempted_at ?? -1) - (b.attempted_at ?? -1) || (b.reserve ?? 0) - (a.reserve ?? 0) || (a.address < b.address ? -1 : 1);
  const pooled = rows.filter((r) => r.pool !== null || r.ticked === 1).sort(order);
  const bare = rows.filter((r) => r.pool === null && r.ticked === 0).sort(order);
  return { pooled, bare };
}

function meta(db: Db, key: string): number | null {
  return (db.prepare("SELECT value FROM price_meta WHERE key = ?").get(key) as { value: number } | undefined)?.value ?? null;
}

/** The tokens of one cycle: at most `size` (calls per cycle x addresses per call). */
export function planCycle(db: Db, monitored: Hex[], size: number, discoveryIntervalS: number, now: number): CyclePlan {
  const { pooled, bare } = lists(
    db,
    monitored.map((a) => a.toLowerCase() as Hex),
  );
  const last = meta(db, "last_discovery_at");
  const discover = bare.length > 0 && (pooled.length === 0 || last === null || now - last >= discoveryIntervalS);
  if (discover) {
    db.prepare("INSERT INTO price_meta (key, value) VALUES ('last_discovery_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(now);
    return { mode: "discover", tokens: bare.slice(0, size).map((r) => r.address) };
  }
  return { mode: "rotate", tokens: pooled.slice(0, size).map((r) => r.address) };
}

/** Records that `tokens` were asked for at `now`, with the top pool and reserve GeckoTerminal named for some. */
export function recordAttempt(db: Db, tokens: Hex[], now: number, found: Map<Hex, { pool: PoolInfo | null; reserveUsd: number | null }>): void {
  const up = db.prepare(
    `INSERT INTO price_rotation (address, attempted_at, pool, dex, quote, reserve_usd) VALUES (@address, @now, @pool, @dex, @quote, @reserve)
     ON CONFLICT(address) DO UPDATE SET attempted_at = excluded.attempted_at,
       pool = coalesce(excluded.pool, pool), dex = coalesce(excluded.dex, dex), quote = coalesce(excluded.quote, quote),
       reserve_usd = coalesce(excluded.reserve_usd, reserve_usd)`,
  );
  db.transaction(() =>
    tokens.forEach((t) => {
      const f = found.get(t.toLowerCase() as Hex);
      up.run({ address: t.toLowerCase(), now, pool: f?.pool?.pool ?? null, dex: f?.pool?.dex ?? null, quote: f?.pool?.quote ?? null, reserve: f?.reserveUsd ?? null });
    }),
  )();
}

/** The `n` monitored tokens with a recorded pool and the largest reserve, for the on-chain fallback. */
export function topPools(db: Db, n: number): PoolRef[] {
  return (
    db
      .prepare(
        `SELECT r.address AS token, t.decimals AS tokenDecimals, r.pool, r.dex, r.quote FROM price_rotation r
         JOIN tokens t ON t.address = r.address
         WHERE t.monitored = 1 AND r.pool IS NOT NULL AND r.dex IS NOT NULL AND r.quote IS NOT NULL
         ORDER BY coalesce(r.reserve_usd, 0) DESC, r.address LIMIT ?`,
      )
      .all(n) as PoolRef[]
  );
}
