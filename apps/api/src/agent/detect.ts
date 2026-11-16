// Notice detector (PRD 4.6.1): compares the last seen snapshot of each token with the current one and returns events.
// Kinds: 1 new token minted, 2 pending update appeared, 3 multiplier changed, 4 pending gone without a change,
// 5 paused_features changed. Pure: no database, no clock beyond the `nowS` argument.
import type { Hex, MultiplierChange } from "../engine/types.js";

export type NoticeKind = 1 | 2 | 3 | 4 | 5;

export interface Pending {
  newMultiplier: string;
  effectiveAt: string;
}

/** What the detector remembers per token between cycles. Multipliers are WAD integers as decimal strings. */
export interface TokenSnapshot {
  token: Hex;
  symbol: string;
  multiplier: string | null;
  pending: Pending | null;
  pausedFeatures: string | null;
  /** Highest multiplier_changes block already turned into an event (or seen at seed). */
  lastChangeBlock: string;
  /** False while the token has no chain reading yet; the first reading becomes the baseline, not news. */
  baseline: boolean;
  /** True when the token first appeared after the seed: its baseline reading makes one kind 1 notice. */
  isNew: boolean;
}

/** Current engine view of one token, as read from the engine database. */
export interface TokenNow {
  token: Hex;
  symbol: string;
  /** Null until the engine has read the token's history. */
  createdBlock: string | null;
  multiplier: string | null;
  newUIMultiplier: string | null;
  effectiveAt: string | null;
  readBlock: string | null;
  readAt: string | null;
  pausedFeatures: string | null;
  syncedAt: string;
  /** Changes recorded by the engine for this token, oldest first. */
  changes: MultiplierChange[];
}

export interface NoticeEvent {
  kind: NoticeKind;
  token: Hex;
  symbol: string;
  /** Idempotency reference: same (token, kind, ref) never makes a second notice. */
  ref: string;
  before: string | null;
  after: string | null;
  block: string | null;
  /** Unix seconds of `block` when known, else of the observation. */
  timestamp: number;
  effectiveAt?: string;
  source: "chain" | "coinbase_api";
}

/** Pending update as the web shows it: a different new multiplier with an effective time still in the future. */
export function pendingOf(t: Pick<TokenNow, "multiplier" | "newUIMultiplier" | "effectiveAt">, nowS: number): Pending | null {
  if (t.newUIMultiplier === null || t.effectiveAt === null) return null;
  if (BigInt(t.effectiveAt) <= BigInt(nowS) || t.newUIMultiplier === t.multiplier) return null;
  return { newMultiplier: t.newUIMultiplier, effectiveAt: t.effectiveAt };
}

function maxChangeBlock(t: TokenNow, floor: string): string {
  return t.changes.reduce((m, c) => (c.block > BigInt(m) ? c.block.toString() : m), floor);
}

/** Snapshot of a token as it is now; used for the seed and after each cycle. */
export function snapshotOf(t: TokenNow, nowS: number, floor = "0", isNew = false): TokenSnapshot {
  if (t.readBlock === null) {
    return { token: t.token, symbol: t.symbol, multiplier: null, pending: null, pausedFeatures: t.pausedFeatures, lastChangeBlock: floor, baseline: false, isNew };
  }
  return {
    baseline: true,
    isNew: false,
    token: t.token,
    symbol: t.symbol,
    multiplier: t.multiplier,
    pending: pendingOf(t, nowS),
    pausedFeatures: t.pausedFeatures,
    lastChangeBlock: maxChangeBlock(t, floor),
  };
}

const isoToS = (iso: string | null, fallback: number) => (iso ? Math.floor(Date.parse(iso) / 1000) : fallback);

/**
 * Events for one token after the seed. `prev === null` means the token was not known at the last cycle. A token's
 * first chain reading is its baseline: a token new since the seed gets kind 1 then, a token known at the seed gets
 * nothing. Without a chain reading there is nothing to compare.
 */
export function detect(prev: TokenSnapshot | null, now: TokenNow, nowS: number): NoticeEvent[] {
  const base = { token: now.token, symbol: now.symbol };
  if (now.readBlock === null) return [];
  if (prev === null || !prev.baseline) {
    if (prev !== null && !prev.isNew) return [];
    return [{ ...base, kind: 1, ref: "minted", before: null, after: now.symbol, block: now.createdBlock, timestamp: nowS, source: "chain" }];
  }
  const out: NoticeEvent[] = [];
  const fresh = now.changes.filter((c) => c.block > BigInt(prev.lastChangeBlock));
  for (const c of fresh) {
    out.push({ ...base, kind: 3, ref: c.block.toString(), before: c.before.toString(), after: c.after.toString(), block: c.block.toString(), timestamp: c.timestamp, source: "chain" });
  }
  const pending = pendingOf(now, nowS);
  const readS = isoToS(now.readAt, nowS);
  if (pending && (!prev.pending || prev.pending.newMultiplier !== pending.newMultiplier || prev.pending.effectiveAt !== pending.effectiveAt)) {
    out.push({
      ...base,
      kind: 2,
      ref: `${pending.effectiveAt}:${pending.newMultiplier}`,
      before: now.multiplier,
      after: pending.newMultiplier,
      block: now.readBlock,
      timestamp: readS,
      effectiveAt: pending.effectiveAt,
      source: "chain",
    });
  }
  if (prev.pending && !pending && fresh.length === 0 && now.multiplier === prev.multiplier) {
    out.push({
      ...base,
      kind: 4,
      ref: `${prev.pending.effectiveAt}:${prev.pending.newMultiplier}`,
      before: prev.pending.newMultiplier,
      after: now.multiplier,
      block: now.readBlock,
      timestamp: readS,
      effectiveAt: prev.pending.effectiveAt,
      source: "chain",
    });
  }
  if ((prev.pausedFeatures ?? "") !== (now.pausedFeatures ?? "")) {
    out.push({ ...base, kind: 5, ref: now.syncedAt, before: prev.pausedFeatures, after: now.pausedFeatures, block: null, timestamp: isoToS(now.syncedAt, nowS), source: "coinbase_api" });
  }
  return out;
}
