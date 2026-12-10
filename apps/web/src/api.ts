// Shapes returned by apps/api (src/web/read.ts, engine/position.ts). Big integers arrive as decimal text.
import { useEffect, useRef, useState } from "react";
import type { TokenPosition } from "../../api/src/engine/position.js";
import type { PriceFields } from "../../api/src/web/stats-types";

export type { TokenPosition };

export interface PriceView {
  nav: { price: number; updatedAt: string | null } | null;
  pool: { price: number; ts: number; asOf: string; reserveUsd: number | null; volume24h: number | null; stale: boolean; source: "gecko" | "onchain" } | null;
  gap: number | null;
}
export interface ChangeView {
  block: string;
  timestamp: number;
  before: string;
  after: string;
  kind: "distribution" | "ratio";
  logVerified: boolean;
  /** Block of the matching multiplier log; earlier than `block` for a scheduled change, null when none matched. */
  announcedBlock: string | null;
}
export interface TokenSummary extends PriceFields {
  address: string;
  symbol: string;
  name: string;
  multiplier: string | null;
  readBlock: string | null;
  readAt: string | null;
  distributions: number;
  ratioChanges: number;
  price: PriceView;
}
export interface TokenDetail extends TokenSummary {
  createdBlock: string | null;
  pausedFeatures: string | null;
  pending: { newMultiplier: string; effectiveAt: number } | null;
  changes: ChangeView[];
}
export interface FeedItem extends ChangeView {
  symbol: string;
  address: string;
}
export type { ProofNotice, SepoliaStats, Stats, UsageSummary } from "../../api/src/web/stats-types";

/** Sent with every call from these pages so usage counts can tell the site from programs (KP28). */
export const CLIENT_HEADERS = { "x-pegang-client": "web" } as const;

export interface WalletView {
  wallet: string;
  block: string;
  tokens: TokenPosition[];
  symbols: Record<string, { symbol: string; name: string }>;
  prices: Record<string, PriceView>;
  /** Monitored tokens whose history is still being read; their holdings are not in `tokens` yet. */
  pendingTokens: number;
  /** Present when every RPC host failed and this is the last good read (ADR 0031). */
  stale?: true;
  asOfBlock?: string;
  asOf?: string;
}
export interface Meta {
  mintNotice: boolean;
  mintUi: boolean;
  explorer: string;
  publicUrl: string | null;
  shareIntent: string | null;
  inbox: boolean;
  receipts: boolean;
  ask: boolean;
  /** Base Sepolia (testnet) relay: the pass and follows are recorded for signed-in wallets, with no fee and no network switch. */
  relay: boolean;
  /** How the wallet page asks again after a 503 or a network failure (limits.json web.wallet_retries); null = no automatic retry. */
  walletRetries: { count: number; base_ms: number; max_ms: number } | null;
  /** The public holder the home page offers as a sample (limits.json web.sampleWallet); null hides the link. */
  sampleWallet: string | null;
  /** Home page latest notices strip (limits.json web.liveStrip, JR4); null hides it. */
  liveStrip?: { count: number; refresh_s: number; retry_s: number } | null;
  /** limits.json engine.price_stale_after_s: a pool price older than this carries a stale tag. */
  priceStaleAfterS?: number;
  /** Base App / Farcaster mini app on (flags.json miniapp): the page calls the mini app SDK ready() inside a host. */
  miniapp?: boolean;
  /** Mini app notifications on (flags.json miniapp_notify): /t/<symbol> offers notices inside a mini app host (J2m). */
  miniappNotify?: boolean;
}
export interface ChainStats {
  live: boolean;
  block?: string;
  passes?: number;
  internalPasses?: number;
  notices?: number;
  noticesOnchain?: number;
  clubs?: { address: string; symbol: string; size: number }[];
  internal?: string[];
}

export type Load<T> =
  | { state: "loading" }
  | { state: "ok"; data: T }
  | { state: "error"; status: number; body: { error?: string; retryAfterS?: number } | null };

export function useApi<T>(path: string | null): Load<T> {
  const [load, setLoad] = useState<Load<T>>({ state: "loading" });
  useEffect(() => {
    if (!path) return;
    let live = true;
    setLoad({ state: "loading" });
    fetch(path, { headers: { ...CLIENT_HEADERS, accept: "application/json" } })
      .then(async (r) => {
        const body = (await r.json().catch(() => null)) as unknown;
        if (!live) return;
        setLoad(r.ok ? { state: "ok", data: body as T } : { state: "error", status: r.status, body: body as { error?: string } | null });
      })
      .catch(() => live && setLoad({ state: "error", status: 0, body: null }));
    return () => {
      live = false;
    };
  }, [path]);
  return load;
}

export interface RetryPolicy {
  count: number;
  base_ms: number;
  max_ms: number;
}

export type Retrying<T> = Load<T> & { attempt: number; waiting: boolean; policy: RetryPolicy | null; again: () => void };

/** Delay before retry `i` (0-based): base_ms × 2^i, at least the Retry-After seconds, at most max_ms. */
export function retryDelay(policy: { base_ms: number; max_ms: number }, i: number, retryAfterS?: number): number {
  return Math.min(policy.max_ms, Math.max(policy.base_ms * 2 ** i, (retryAfterS ?? 0) * 1000));
}

/**
 * useApi that asks again by itself after a 503 or a network failure (ADR 0031), up to `count` times (policy from the 503
 * body, else from /api/meta) with
 * exponential back-off; `waiting` is true while a retry is due. Other errors (400, 429) are shown at once. `again()`
 * starts over from the first try.
 */
export function useRetryingApi<T>(path: string | null, policy: RetryPolicy | null): Retrying<T> {
  const [round, setRound] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<Load<T>>({ state: "loading" });
  const [waiting, setWaiting] = useState(false);
  const [used, setUsed] = useState<RetryPolicy | null>(null);
  // The policy arrives with /api/meta, often after the first try has started; a ref keeps that from refetching.
  const policyRef = useRef(policy);
  policyRef.current = policy;
  useEffect(() => {
    if (!path) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = (i: number) => {
      setAttempt(i);
      fetch(path, { headers: { ...CLIENT_HEADERS, accept: "application/json" } })
        .then(async (r) => {
          const body = (await r.json().catch(() => null)) as unknown;
          return { ok: r.ok, status: r.status, body };
        })
        .catch(() => ({ ok: false, status: 0, body: null as unknown }))
        .then((r) => {
          if (!live) return;
          const err = r.body as { error?: string; retryAfterS?: number; retries?: RetryPolicy } | null;
          const policy = err?.retries ?? policyRef.current;
          if (!r.ok && (r.status === 503 || r.status === 0) && policy && i < policy.count) {
            setUsed(policy);
            setWaiting(true);
            timer = setTimeout(() => {
              setWaiting(false);
              run(i + 1);
            }, retryDelay(policy, i, err?.retryAfterS));
            return;
          }
          setWaiting(false);
          setLoad(r.ok ? { state: "ok", data: r.body as T } : { state: "error", status: r.status, body: err });
        });
    };
    setLoad({ state: "loading" });
    run(0);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [path, round]);
  return { ...load, attempt, waiting, policy: used ?? policy, again: () => setRound((n) => n + 1) };
}

/** One agent notice (GET /api/notices, /api/notices/<id>). */
export interface NoticeItem {
  id: number;
  kind: number;
  token: string;
  symbol: string;
  dataHash: string;
  createdAt: string;
  /** Base block the notice was read at (from its document); null when the document has none. */
  block?: string | null;
  status: "offchain" | "queued" | "posted";
  document: string;
  tx: string | null;
  /** "base-sepolia" for Base Sepolia (testnet) notices, "base" for mainnet, null before posting. */
  network?: string | null;
  onchainId: string | null;
  doc?: Record<string, string | null>;
}

/** /feed notice entries (GET /api/feed/notices): multiplier notices first, routine notices folded per UTC day. */
export type NoticeFeedEntry =
  | ({ type: "notice" } & NoticeItem)
  | { type: "group"; kind: number; day: string; count: number; notices: NoticeItem[] };

/** Club page data (GET /api/c/<symbol>). */
export interface ClubData {
  symbol: string;
  name: string;
  address: string;
  live: boolean;
  size: { block: string; size: number; internalIn: number } | null;
  members: { block: string; list: { address: string; block: string }[] } | null;
  holders: { count: number; updatedAt: string | null; fetchedAt: number } | null;
  share: number | null;
  notices: NoticeItem[];
}
