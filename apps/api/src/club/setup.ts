// Builds the club route dependencies from the pass dependencies (contracts, reader, internal wallets) and config:
// limits.json club, mainnet.json rpc.logs for the ClubJoined log query (the local chain RPC when contracts are
// overridden for browser tests) and geckoTerminalApi for holder counts.
import { createPublicClient, http, type PublicClient } from "viem";
import { loadConfig } from "../config.js";
import type { Db } from "../engine/db.js";
import type { HttpGet } from "../engine/prices.js";
import type { PassDeps } from "../pass/routes.js";
import { noticeText } from "../web/og-text.js";
import { recentJoins, type JoinLimits } from "./chain.js";
import { holderCounts, type HolderCounts, type HolderLimits } from "./holders.js";
import type { ClubDeps, ClubLimits } from "./routes.js";

export type ClubSettings = ClubLimits & JoinLimits & HolderLimits;

export function clubDeps(db: Db, pass: PassDeps, get: HttpGet, opts: { local?: boolean; holders?: HolderCounts } = {}): ClubDeps {
  const mainnet = loadConfig<{ rpc: { logs: string }; geckoTerminalApi: string }>("mainnet");
  const limits = loadConfig<{ club: ClubSettings; pass: { cache_s: number }; web: { source_explorer: string } }>("limits");
  const c = pass.reader?.contracts;
  const rpc = c && opts.local ? c.rpc : mainnet.rpc.logs;
  const client = c ? (createPublicClient({ transport: http(rpc, { retryCount: 1, timeout: 15_000 }) }) as PublicClient) : null;
  return {
    db,
    reader: pass.reader,
    joins: c && client ? recentJoins(client, c.pass, limits.club, limits.pass.cache_s) : null,
    holders: opts.holders ?? holderCounts(get, mainnet.geckoTerminalApi, limits.club),
    internal: pass.internal,
    limits: limits.club,
    publicUrl: pass.publicUrl,
    explorer: limits.web.source_explorer,
    noticeText: noticeText(),
  };
}
