// Pass views built from contract reads (chain.ts) and the engine's token records. No amounts appear in these views: the
// public pass page and the share card show memberships and counts only (PRD 4.8, 4.9).
import { Attribution } from "ox/erc8021";
import type { Hex } from "../engine/types.js";
import type { PassReader } from "./chain.js";

export interface Candidate {
  address: Hex;
  symbol: string;
}

export interface PassView {
  address: Hex;
  id: string;
  since: number;
  block: string;
  clubs: Candidate[];
  receipts: number;
  /** Distribution-type multiplier changes on the pass's club tokens since the pass was issued. */
  dividendEvents: number;
}

export interface ChainStats {
  block: string;
  passes: number;
  internalPasses: number;
  /** Notices posted on chain by the notice contract (the agent's full record count is `notices`, web/record.ts). */
  noticesOnchain: number;
  clubs: { address: Hex; symbol: string; size: number }[];
  internal: Hex[];
}

const lower = (a: string) => a.toLowerCase() as Hex;

/** ERC-8021 data suffix for the project's builder code, appended to every user transaction (PRD 4.8, KP10). */
export function builderSuffix(code: string): Hex {
  return Attribution.toDataSuffix({ codes: [code] }) as Hex;
}

export async function passView(
  reader: PassReader,
  symbols: Record<string, string>,
  dividendEvents: (token: Hex, sinceS: number) => number,
  address: Hex,
): Promise<PassView | null> {
  const h = await reader.holder(address);
  if (h.id === 0n) return null;
  const since = Number(h.since);
  const clubs = h.clubs.map((t) => ({ address: lower(t), symbol: symbols[lower(t)] ?? t.slice(0, 8) }));
  return {
    address: lower(address),
    id: h.id.toString(),
    since,
    block: h.block.toString(),
    clubs,
    receipts: Number(h.receipts),
    dividendEvents: clubs.reduce((n, c) => n + dividendEvents(c.address, since), 0),
  };
}

/** Tokens the wallet can put on a pass: listed in PegangAgent and a balance above zero at the read block. */
export async function eligibility(reader: PassReader, candidates: Candidate[], address: Hex, maxTokens: number) {
  const [holder, bal] = await Promise.all([reader.holder(address, true), reader.balances(address, candidates.map((c) => c.address))]);
  const tokens = candidates.filter((_, i) => bal.listed[i] && (bal.balances[i] ?? 0n) > 0n).slice(0, maxTokens);
  return { block: bal.block.toString(), passId: holder.id === 0n ? null : holder.id.toString(), tokens };
}

/** Chain counts with the project's internal wallets taken out (PRD 4.8 /stats). */
export async function chainStats(reader: PassReader, candidates: Candidate[], internal: Hex[]): Promise<ChainStats> {
  const [totals, ...own] = await Promise.all([reader.totals(candidates.map((c) => c.address)), ...internal.map((w) => reader.holder(w))]);
  const withPass = own.filter((h) => h.id !== 0n);
  const internalIn = (t: Hex) => withPass.filter((h) => h.clubs.some((c) => lower(c) === t)).length;
  return {
    block: totals.block.toString(),
    passes: Number(totals.passes) - withPass.length,
    internalPasses: withPass.length,
    noticesOnchain: Number(totals.notices),
    clubs: candidates
      .map((c, i) => ({ address: c.address, symbol: c.symbol, size: Number(totals.clubSizes[i] ?? 0n) - internalIn(lower(c.address)) }))
      .filter((c) => c.size > 0),
    internal: internal.map(lower),
  };
}
