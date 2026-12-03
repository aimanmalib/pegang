// Shapes returned by apps/api (src/web/read.ts, engine/position.ts). Big integers arrive as decimal text.
import { useEffect, useState } from "react";
import type { TokenPosition } from "../../api/src/engine/position.js";

export type { TokenPosition };

export interface PriceView {
  nav: { price: number; updatedAt: string | null } | null;
  pool: { price: number; ts: number; reserveUsd: number | null; volume24h: number | null; stale: boolean } | null;
  gap: number | null;
}
export interface ChangeView {
  block: string;
  timestamp: number;
  before: string;
  after: string;
  kind: "distribution" | "ratio";
  logVerified: boolean;
}
export interface TokenSummary {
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
export type { ProofNotice, Stats } from "../../api/src/web/stats-types";

export interface WalletView {
  wallet: string;
  block: string;
  tokens: TokenPosition[];
  symbols: Record<string, { symbol: string; name: string }>;
  prices: Record<string, PriceView>;
  /** Monitored tokens whose history is still being read; their holdings are not in `tokens` yet. */
  pendingTokens: number;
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
    fetch(path, { headers: { accept: "application/json" } })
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

/** One agent notice (GET /api/notices, /api/notices/<id>). */
export interface NoticeItem {
  id: number;
  kind: number;
  token: string;
  symbol: string;
  dataHash: string;
  createdAt: string;
  status: "offchain" | "queued" | "posted";
  document: string;
  tx: string | null;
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
