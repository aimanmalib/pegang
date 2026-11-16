// Weekly report (PRD 4.6.4): for each token with a reference price, the widest and narrowest pool gap over the
// weekend, liquidity, last week's multiplier changes and notices, and the updates scheduled for this week. Facts only;
// every number comes from the engine tables. Windows are offsets from Monday 00:00 UTC (limits.json weekly).
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import { scheduledOf, type TokenNow } from "../agent/detect.js";

export const WEEKLY_VERSION = "1";

export interface WeeklyLimits {
  /** Hours from Monday 00:00 UTC to the weekend start (negative = the Friday before). */
  weekend_from_h: number;
  /** Hours from Monday 00:00 UTC to the weekend end. */
  weekend_to_h: number;
  /** Hour (UTC) on Monday when the report is built. */
  run_hour_utc: number;
  /** Largest allowed hole between ticks (and at either edge) for a token to count as covering the weekend. */
  coverage_max_gap_s: number;
  check_interval_s: number;
  list_limit: number;
}

export interface GapPoint {
  /** pool / reference - 1, rounded to 6 decimals. */
  gap: number;
  ts: number;
}

export interface WeeklyToken {
  token: Hex;
  symbol: string;
  ticks: number;
  gapMax: GapPoint;
  gapMin: GapPoint;
  /** Latest pool liquidity and 24 h volume inside the weekend (USD). */
  reserveUsd: number | null;
  volume24h: number | null;
}

export interface WeeklyReport {
  version: string;
  /** Monday of the report, YYYY-MM-DD. */
  date: string;
  weekend: { from: number; to: number };
  week: { from: number; to: number };
  tokens: WeeklyToken[];
  /** Tokens with a reference price whose ticks do not cover the weekend. */
  notCovered: string[];
  changes: { token: Hex; symbol: string; block: string; timestamp: number; kind: string; before: string; after: string }[];
  notices: { id: number; token: Hex; symbol: string; kind: number }[];
  scheduled: { token: Hex; symbol: string; newMultiplier: string; effectiveAt: string }[];
}

const DAY = 86_400;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Monday 00:00 UTC (unix seconds) of the week containing `nowS`. */
export function mondayOf(nowS: number): number {
  const day = Math.floor(nowS / DAY);
  // 1970-01-01 was a Thursday: (day + 3) % 7 is 0 on Mondays.
  return (day - ((day + 3) % 7)) * DAY;
}

export const isoDate = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);

export function windows(monday: number, l: WeeklyLimits) {
  return {
    weekend: { from: monday + l.weekend_from_h * 3600, to: monday + l.weekend_to_h * 3600 },
    week: { from: monday - 7 * DAY, to: monday },
  };
}

/** True when the ticks reach both edges of [from, to] and never leave a hole wider than maxGap. */
export function covers(ts: number[], from: number, to: number, maxGap: number): boolean {
  if (ts.length === 0) return false;
  let prev = from;
  for (const t of ts) {
    if (t - prev > maxGap) return false;
    prev = t;
  }
  return to - prev <= maxGap;
}

interface Tick {
  ts: number;
  pool_price: number;
  nav_price: number;
  reserve_usd: number | null;
  volume_24h: number | null;
}

function tokenWeekend(db: Db, token: Hex, symbol: string, from: number, to: number, maxGap: number): WeeklyToken | null {
  const ticks = db
    .prepare(
      `SELECT p.ts, p.pool_price, n.nav_price, p.reserve_usd, p.volume_24h FROM pool_ticks p
       JOIN nav_ticks n ON n.address = p.address AND n.ts = p.ts
       WHERE p.address = ? AND p.ts >= ? AND p.ts <= ? ORDER BY p.ts`,
    )
    .all(token, from, to) as Tick[];
  if (!covers(ticks.map((t) => t.ts), from, to, maxGap)) return null;
  const points = ticks.map((t) => ({ gap: round6(t.pool_price / t.nav_price - 1), ts: t.ts }));
  const pick = (better: (a: GapPoint, b: GapPoint) => boolean) => points.reduce((m, p) => (better(p, m) ? p : m));
  const last = ticks[ticks.length - 1]!;
  return {
    token,
    symbol,
    ticks: ticks.length,
    gapMax: pick((a, b) => a.gap > b.gap),
    gapMin: pick((a, b) => a.gap < b.gap),
    reserveUsd: last.reserve_usd,
    volume24h: last.volume_24h,
  };
}

/** Builds the report for the Monday `monday` from the engine tables and the current token readings. */
export function buildWeekly(db: Db, tokens: TokenNow[], monday: number, l: WeeklyLimits): WeeklyReport {
  const { weekend, week } = windows(monday, l);
  const withNav = db
    .prepare("SELECT DISTINCT address FROM nav_ticks WHERE ts >= ? AND ts <= ?")
    .all(weekend.from, weekend.to)
    .map((r) => (r as { address: Hex }).address);
  const symbols = new Map(tokens.map((t) => [t.token.toLowerCase(), t.symbol]));
  const covered: WeeklyToken[] = [];
  const notCovered: string[] = [];
  for (const a of withNav) {
    const symbol = symbols.get(a);
    if (!symbol) continue;
    const t = tokenWeekend(db, a, symbol, weekend.from, weekend.to, l.coverage_max_gap_s);
    if (t) covered.push(t);
    else notCovered.push(symbol);
  }
  const changes = (
    db
      .prepare("SELECT address, block, timestamp, kind, before, after FROM multiplier_changes WHERE timestamp >= ? AND timestamp < ? ORDER BY timestamp")
      .all(week.from, week.to) as { address: Hex; block: string; timestamp: number; kind: string; before: string; after: string }[]
  ).map((c) => ({ token: c.address.toLowerCase() as Hex, symbol: symbols.get(c.address.toLowerCase()) ?? "", block: c.block, timestamp: c.timestamp, kind: c.kind, before: c.before, after: c.after }));
  const hasNotices = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'notices'").get() !== undefined;
  const notices = hasNotices
    ? (db
        .prepare("SELECT id, token, symbol, kind FROM notices WHERE kind <> 6 AND created_at >= ? AND created_at < ? ORDER BY id")
        .all(new Date(week.from * 1000).toISOString(), new Date(week.to * 1000).toISOString()) as WeeklyReport["notices"])
    : [];
  const scheduled = tokens
    .map((t) => ({ t, s: scheduledOf(t) }))
    .filter(({ s }) => s !== null && Number(s.effectiveAt) >= monday && Number(s.effectiveAt) < monday + 7 * DAY)
    .map(({ t, s }) => ({ token: t.token.toLowerCase() as Hex, symbol: t.symbol, newMultiplier: s!.newMultiplier, effectiveAt: s!.effectiveAt }));
  const bySymbol = (a: { symbol: string }, b: { symbol: string }) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0);
  return {
    version: WEEKLY_VERSION,
    date: isoDate(monday),
    weekend,
    week,
    tokens: covered.sort(bySymbol),
    notCovered: notCovered.sort(),
    changes,
    notices,
    scheduled: scheduled.sort(bySymbol),
  };
}
