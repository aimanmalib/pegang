// Coinbase tokenized-stocks API (public, no key, paginated with page_token). Only tokens with first_mint_date are
// monitored (PRD 4.4.1). The API multiplier is a float and is kept for reference only; the engine uses chain WAD values.
// Company logos are not stored (PRD 0.8 red line: no company logos).
import type { TokenRow } from "./db.js";
import type { Hex } from "./types.js";

export type FetchJson = (url: string) => Promise<unknown>;

export interface ApiToken {
  contract_address?: string;
  symbol?: string;
  name?: string;
  decimals?: number;
  multiplier?: number | string;
  first_mint_date?: string;
  nav_price?: number | string;
  nav_price_updated_at?: string;
  paused_features?: unknown;
}

export async function fetchAllTokens(fetchJson: FetchJson, base: string, maxPages: number): Promise<ApiToken[]> {
  const tokens: ApiToken[] = [];
  let pageToken = "";
  for (let page = 0; ; page++) {
    if (page >= maxPages) throw new Error(`coinbase: more than ${maxPages} pages`);
    const url = pageToken ? `${base}?page_token=${encodeURIComponent(pageToken)}` : base;
    const body = (await fetchJson(url)) as { tokens?: ApiToken[]; next_page_token?: string };
    tokens.push(...(body.tokens ?? []));
    pageToken = body.next_page_token ?? "";
    if (!pageToken) return tokens;
  }
}

const isAddress = (a: unknown): a is Hex => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a);

export function toTokenRow(t: ApiToken): TokenRow | null {
  if (!isAddress(t.contract_address) || !t.symbol) return null;
  const nav = t.nav_price === undefined ? null : Number(t.nav_price);
  return {
    address: t.contract_address,
    symbol: t.symbol,
    name: t.name ?? t.symbol,
    decimals: t.decimals ?? 0,
    first_mint_date: t.first_mint_date ?? null,
    api_multiplier: t.multiplier === undefined ? null : String(t.multiplier),
    nav_price: nav !== null && Number.isFinite(nav) ? nav : null,
    nav_price_updated_at: t.nav_price_updated_at ?? null,
    paused_features: t.paused_features === undefined ? null : JSON.stringify(t.paused_features),
    monitored: t.first_mint_date ? 1 : 0,
  };
}

/** Default fetcher: D11, a 403 or 429 stops the cycle for this host. */
export const httpFetchJson: FetchJson = async (url) => {
  const res = await fetch(url);
  if (res.status === 403 || res.status === 429) throw new Error(`stop: ${new URL(url).host} answered HTTP ${res.status}`);
  if (!res.ok) throw new Error(`coinbase: HTTP ${res.status}`);
  return res.json();
};
