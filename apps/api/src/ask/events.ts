// Tool results for Tanya Pegang token_info and token_events: the engine's token view rewritten as plain values (P17).
// Multipliers are decimals (8, not the 1e18-scaled integer), change types, notice kinds and log checks are sentences
// from config/i18n, and no internal field, column, table or source name reaches the model, so an answer cannot repeat it.
import { formatUnits } from "viem";
import { hasNoticeTables, noticesForToken } from "../agent/store.js";
import { loadMessages } from "../config.js";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import type { PriceView } from "../engine/prices.js";
import { tokenDetail, type ChangeView } from "../web/read.js";

export interface PlainTexts {
  verified: string;
  unverified: string;
  scheduled: string;
  distribution: string;
  ratio: string;
  kinds: Record<string, string>;
}

/** English tool texts; the model answers in the question's language from these. */
export function plainTexts(): PlainTexts {
  const m = loadMessages("en") as { token: { verified: string; unverified: string; distribution: string; ratio: string }; ask: { checkScheduled: string }; notices: { kinds: Record<string, string> } };
  return { verified: m.token.verified, unverified: m.token.unverified, scheduled: m.ask.checkScheduled, distribution: m.token.distribution, ratio: m.token.ratio, kinds: m.notices.kinds };
}

/** A 1e18-scaled multiplier as a decimal ("8000000000000000000" -> "8"); anything else passes through. */
export function plainMultiplier(v: string | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  return /^\d+$/.test(v) ? formatUnits(BigInt(v), 18) : v;
}

const isoOf = (s: number | string | null | undefined): string | null => {
  const n = Number(s);
  return s === null || s === undefined || !Number.isFinite(n) || n <= 0 ? null : new Date(n * 1000).toISOString();
};

/** One sentence: matched in its own block, scheduled (took effect with no log there, announced earlier), or unmatched. */
export function logSentence(c: Pick<ChangeView, "block" | "logVerified" | "announcedBlock">, t: Pick<PlainTexts, "verified" | "unverified" | "scheduled"> = plainTexts()): string {
  if (!c.logVerified) return t.unverified.replace("{block}", c.block);
  if (c.announcedBlock && c.announcedBlock !== c.block) return t.scheduled.replace("{block}", c.block).replace("{announced}", c.announcedBlock);
  return t.verified;
}

export function plainChange(c: ChangeView, t: PlainTexts) {
  return { block: c.block, date: isoOf(c.timestamp), multiplierBefore: plainMultiplier(c.before), multiplierAfter: plainMultiplier(c.after), type: t[c.kind], check: logSentence(c, t) };
}

const MULTIPLIER_KINDS = new Set(["2", "3", "4"]);

/** A notice as its page shows it: what happened, multipliers as decimals, block and dates; never its raw document. */
export function plainNotice(n: { id: number; kind: number; createdAt: string; body: string }, t: PlainTexts) {
  let d: Record<string, string | null>;
  try {
    d = JSON.parse(n.body) as Record<string, string | null>;
  } catch {
    d = {};
  }
  const kind = String(n.kind);
  const multipliers = MULTIPLIER_KINDS.has(kind);
  return {
    id: n.id,
    what: t.kinds[kind] ?? null,
    noticedAt: n.createdAt,
    multiplierBefore: multipliers ? plainMultiplier(d.before) : null,
    multiplierAfter: multipliers ? plainMultiplier(d.after) : null,
    // Kind 3 carries the block the change took effect in; the others the block Pegang read the token at (for a
    // scheduled update that is after its announcement, so it is never called the announcement block).
    ...(kind === "3" ? { changedAtBlock: d.block ?? null } : { seenAtBlock: d.block ?? null }),
    takesEffect: isoOf(d.effectiveAt),
  };
}

/** Reference (Coinbase) and pool prices in USD with their times; the gap as a percentage of the reference. */
export function plainPrice(p: PriceView) {
  return {
    referencePriceUsd: p.nav?.price ?? null,
    referenceUpdatedAt: p.nav?.updatedAt ?? null,
    poolPriceUsd: p.pool?.price ?? null,
    poolPriceAt: isoOf(p.pool?.ts),
    poolPriceOutdated: p.pool?.stale ?? null,
    poolLiquidityUsd: p.pool?.reserveUsd ?? null,
    poolVolume24hUsd: p.pool?.volume24h ?? null,
    gapPercent: p.gap === null ? null : Math.round(p.gap * 10_000) / 100,
  };
}

export function tokenInfo(db: Db, symbol: string, nowS: number) {
  const t = tokenDetail(db, symbol, nowS);
  if (!t) return null;
  const tx = plainTexts();
  return {
    symbol: t.symbol,
    name: t.name,
    address: t.address,
    multiplier: plainMultiplier(t.multiplier),
    readBlock: t.readBlock,
    readAt: t.readAt,
    distributions: t.distributions,
    ratioChanges: t.ratioChanges,
    price: plainPrice(t.price),
    createdBlock: t.createdBlock,
    firstMintDate: t.firstMintDate,
    pausedFeatures: t.pausedFeatures,
    scheduledUpdate: t.pending ? { multiplier: plainMultiplier(t.pending.newMultiplier), from: isoOf(t.pending.effectiveAt) } : null,
    changes: t.changes.map((c) => plainChange(c, tx)),
  };
}

export function tokenEvents(db: Db, symbol: string, nowS: number, noticeLimit: number) {
  const info = tokenInfo(db, symbol, nowS);
  if (!info) return null;
  const tx = plainTexts();
  const notices = hasNoticeTables(db) ? noticesForToken(db, info.address as Hex, noticeLimit).map((n) => plainNotice(n, tx)) : [];
  return { symbol: info.symbol, address: info.address, scheduledUpdate: info.scheduledUpdate, changes: info.changes, notices };
}
