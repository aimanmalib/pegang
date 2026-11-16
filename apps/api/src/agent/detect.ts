// Notice detector (PRD 4.6.1): compares the last seen snapshot of each token with the current one and returns events.
// Kinds: 1 new token minted, 2 pending update appeared, 3 multiplier changed, 4 pending gone without a change,
// 5 paused_features changed. Pure: no database, no clock beyond the `nowS` argument.
// Time rule: whether an update is still in the future is judged at the reading's own time (`readAt`), never at the
// cycle clock, because the multiplier in the same row was read then. A scheduled update whose time passed with no
// change yet is not withdrawn: the snapshot keeps it until the multiplier change (kind 3) arrives.
import type { Hex, MultiplierChange } from "../engine/types.js";

export type NoticeKind = 1 | 2 | 3 | 4 | 5 | 6;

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
  source: "chain" | "coinbase_api" | "weekly_report";
}

function maxChangeBlock(t: TokenNow, floor: string): string {
  return t.changes.reduce((m, c) => (c.block > BigInt(m) ? c.block.toString() : m), floor);
}

/**
 * The update scheduled on chain at the reading, whatever its time: a set new multiplier that differs from the current
 * one. Snapshots keep this (not `pendingOf`) so an update past its time but not yet applied is still remembered.
 */
export function scheduledOf(t: Pick<TokenNow, "multiplier" | "newUIMultiplier" | "effectiveAt">): Pending | null {
  if (t.newUIMultiplier === null || t.effectiveAt === null || t.newUIMultiplier === t.multiplier) return null;
  return { newMultiplier: t.newUIMultiplier, effectiveAt: t.effectiveAt };
}

const samePending = (a: Pending | null, b: Pending | null) =>
  a !== null && b !== null && a.newMultiplier === b.newMultiplier && a.effectiveAt === b.effectiveAt;

/** Snapshot of a token as it is now; used for the seed and after each cycle. */
export function snapshotOf(t: TokenNow, _nowS: number, floor = "0", isNew = false): TokenSnapshot {
  if (t.readBlock === null) {
    return { token: t.token, symbol: t.symbol, multiplier: null, pending: null, pausedFeatures: t.pausedFeatures, lastChangeBlock: floor, baseline: false, isNew };
  }
  return {
    baseline: true,
    isNew: false,
    token: t.token,
    symbol: t.symbol,
    multiplier: t.multiplier,
    pending: scheduledOf(t),
    pausedFeatures: t.pausedFeatures,
    lastChangeBlock: maxChangeBlock(t, floor),
  };
}

const isoToS = (iso: string | null, fallback: number) => (iso ? Math.floor(Date.parse(iso) / 1000) : fallback);
const readTimeS = (iso: string | null): number | null => {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
};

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
  // Kinds 2 and 4 depend on time; without the reading's own time they are not judged at all.
  const readS = readTimeS(now.readAt);
  const scheduled = scheduledOf(now);
  if (readS !== null && scheduled && !samePending(prev.pending, scheduled) && BigInt(scheduled.effectiveAt) > BigInt(readS)) {
    out.push({
      ...base,
      kind: 2,
      ref: `${scheduled.effectiveAt}:${scheduled.newMultiplier}`,
      before: now.multiplier,
      after: scheduled.newMultiplier,
      block: now.readBlock,
      timestamp: readS,
      effectiveAt: scheduled.effectiveAt,
      source: "chain",
    });
  }
  // Withdrawn = the scheduled update was cleared on chain while its time was still ahead of the reading, with no
  // multiplier change. An update that merely reached its time is not a withdrawal; new terms replacing old ones are
  // reported once, as kind 2 with the new terms.
  const withdrawn =
    readS !== null &&
    prev.pending !== null &&
    scheduled === null &&
    BigInt(prev.pending.effectiveAt) > BigInt(readS) &&
    fresh.length === 0 &&
    now.multiplier === prev.multiplier;
  if (withdrawn && prev.pending) {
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
