// Wallet position maths (PRD 4.4.5). Pure: chain reads and the archive cache live in position-store.ts.
// Exact integers throughout: raw balance (1e8) x multiplier (WAD 1e18) gives share-equivalent units at scale 1e26.
// Only "distribution" changes count as dividends; "ratio" changes are shown, never counted.
import type { PriceView } from "./prices.js";
import type { Hex, MultiplierChange } from "./types.js";

export const RAW_SCALE = 10n ** 8n;
export const WAD = 10n ** 18n;
/** Units are carried as integers at this scale (raw 1e8 x multiplier 1e18). */
export const UNIT_SCALE = RAW_SCALE * WAD;

export interface TokenInput {
  token: Hex;
  /** balanceOf(wallet) at the head block. */
  raw: bigint;
  multiplier: bigint;
  newUIMultiplier: bigint | null;
  effectiveAt: bigint | null;
  changes: MultiplierChange[];
  /** balanceOf(wallet) at block_i - 1 for each distribution block_i; missing = history unavailable. */
  rawBefore: Map<bigint, bigint>;
  price: PriceView;
}

export interface PriceUsed {
  usd: number;
  source: "reference" | "pool";
  /** ISO time of the reference price, or unix seconds of the pool tick. */
  at: string | number | null;
  stale: boolean;
}

export interface TokenPosition {
  token: Hex;
  raw: string;
  /** Share-equivalent units, 8 decimals, rounded down. */
  units: string;
  /** Sum of delta_i over distributions held, 8 decimals, rounded down; null when an archive read was unavailable. */
  dividendUnits: string | null;
  eventsHeld: number;
  distributions: number;
  ratioChanges: number;
  /** A multiplier update scheduled after `nowS`. */
  pending: { effectiveAt: number; unitsAfter: string } | null;
  price: PriceUsed | null;
  valueUsd: number | null;
  dividendValueUsd: number | null;
  historyUnavailable: boolean;
}

/** Decimal string of an integer at `scale`, rounded down to `dp` places. */
export function formatScaled(v: bigint, scale: bigint, dp = 8): string {
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const step = scale / 10n ** BigInt(dp);
  const truncated = abs / step;
  const unit = 10n ** BigInt(dp);
  const s = `${truncated / unit}.${(truncated % unit).toString().padStart(dp, "0")}`;
  return neg ? `-${s}` : s;
}

/** Units at scale UNIT_SCALE: raw x multiplier. */
export const unitsScaled = (raw: bigint, multiplier: bigint): bigint => raw * multiplier;

/** Reference price when the token has one, else the pool price; the source is always labelled. */
export function pickPrice(p: PriceView): PriceUsed | null {
  if (p.nav) return { usd: p.nav.price, source: "reference", at: p.nav.updatedAt, stale: false };
  if (p.pool) return { usd: p.pool.price, source: "pool", at: p.pool.ts, stale: p.pool.stale };
  return null;
}

const toNumber = (v: bigint, scale: bigint): number => Number(v) / Number(scale);

export function tokenPosition(t: TokenInput, nowS: number): TokenPosition {
  let dividend = 0n;
  let eventsHeld = 0;
  let missing = false;
  const distributions = t.changes.filter((c) => c.kind === "distribution");
  for (const c of distributions) {
    const rawI = t.rawBefore.get(c.block);
    if (rawI === undefined) {
      missing = true;
      continue;
    }
    if (rawI > 0n) eventsHeld += 1;
    dividend += rawI * (c.after - c.before);
  }
  const units = unitsScaled(t.raw, t.multiplier);
  const pendingAt = t.effectiveAt !== null && t.effectiveAt > BigInt(nowS) ? t.effectiveAt : null;
  const pending =
    pendingAt !== null && t.newUIMultiplier !== null
      ? { effectiveAt: Number(pendingAt), unitsAfter: formatScaled(unitsScaled(t.raw, t.newUIMultiplier), UNIT_SCALE) }
      : null;
  const price = pickPrice(t.price);
  const valueUsd = price ? toNumber(t.raw, RAW_SCALE) * price.usd : null;
  // dividend_units x (token price / (multiplier / 1e18)): the price of one share-equivalent unit.
  const unitPrice = price ? price.usd / toNumber(t.multiplier, WAD) : null;
  return {
    token: t.token,
    raw: t.raw.toString(),
    units: formatScaled(units, UNIT_SCALE),
    dividendUnits: missing ? null : formatScaled(dividend, UNIT_SCALE),
    eventsHeld,
    distributions: distributions.length,
    ratioChanges: t.changes.length - distributions.length,
    pending,
    price,
    valueUsd,
    dividendValueUsd: missing || unitPrice === null ? null : toNumber(dividend, UNIT_SCALE) * unitPrice,
    historyUnavailable: missing,
  };
}
