// Offline preview server for browser tests and screenshots. Seeds an in-memory store from recorded fixtures (Coinbase token
// list, recorded multiplier changes and holder balances, one recorded GeckoTerminal response) and serves the built web app.
// No network access. Usage: tsx src/web/preview.ts <port> [webDist]
import type { FeedGrouping } from "./feed-groups.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../config.js";
import { toTokenRow, type ApiToken } from "../engine/coinbase.js";
import { insertNotice, openNoticeTables } from "../agent/store.js";
import { changesFor, openDb, saveBootstrap, saveReading, upsertTokens, type TokenRow } from "../engine/db.js";
import { classifyChange } from "../engine/classify.js";
import { priceLimits, type EngineLimits } from "../engine/index.js";
import type { WalletPosition } from "../engine/position-store.js";
import { tokenPosition } from "../engine/position.js";
import { pollPrices, priceView } from "../engine/prices.js";
import type { Hex } from "../engine/types.js";
import { walletLookup, type LookupLimits } from "../wallet/lookup.js";
import type { TrustConfig } from "./client.js";
import { v1Deps } from "../v1/setup.js";
import { openUsageDb } from "../usage/counter.js";
import { usageFromConfig } from "../usage/setup.js";
import { buildServer, type LiveStrip, type WalletRetries } from "./server.js";
import { passDeps } from "../pass/setup.js";
import { clubDeps } from "../club/setup.js";
import { parseHolders } from "../club/holders.js";
import { ogText } from "./og-text.js";
import { cspHeader, type CspDirectives } from "./csp.js";
import { localChain } from "../pass/local.js";
import { localRelay } from "../relay/local.js";
import { relayRoutes, type RelayParts } from "../relay/setup.js";
import { localInbox } from "../inbox/local.js";
import { passClubs } from "../inbox/setup.js";
import { passReader } from "../pass/chain.js";
import { localReceipts } from "../receipt/setup.js";
import { seedWeekly } from "../weekly/seed.js";
import { weeklyDeps } from "../weekly/setup.js";

const repo = fileURLToPath(new URL("../../../../", import.meta.url));
const fixture = <T>(name: string) => JSON.parse(readFileSync(resolve(repo, "evidence/fixtures", name), "utf8")) as T;

interface Holder {
  token: Hex;
  holder: Hex;
  block: number;
  before: string;
  after: string;
  raw: string;
}
const positions = fixture<{ measuredAt: string; holders: Holder[]; geckoTerminalMulti: { body: unknown } }>("positions.json");
const tokens = fixture<{ tokens: ApiToken[] }>("coinbase-tokens.json");
const tokenInfo = fixture<{ measuredAt: string; tokens: Record<string, { body: unknown }> }>("token-info.json");
const limits = loadConfig<{ engine: EngineLimits; trust: TrustConfig; lookup: LookupLimits; web: { wallet_retries: WalletRetries; sampleWallet?: string | null; liveStrip?: LiveStrip | null; feed_limit: number; feed_groups?: FeedGrouping; proof_notice_id?: number | null; source_explorer: string; share_intent: string; public_url: string; csp: CspDirectives } }>("limits");
const flags = loadConfig<{ us_block_mint: boolean; mint_ui: boolean }>("flags");

/** Base produces one block every 2 s from genesis; used only to date recorded fixture blocks. */
const BASE_GENESIS_S = 1686789347;
const blockTime = (b: number) => BASE_GENESIS_S + 2 * b;

/** With PEGANG_ANVIL_JSON + PEGANG_ANVIL_RPC (scripts/anvil-local.sh) the pass routes read the local chain and minting is on. */
const relayFor = (parts: RelayParts) => (base: Parameters<typeof relayRoutes>[1]) => relayRoutes(parts, base);

export async function previewServer(webDist: string | null, origin = "http://127.0.0.1:4321") {
  const local = await localChain();
  const db = openDb(":memory:");
  const measured = Math.floor(Date.parse(positions.measuredAt) / 1000);
  const recorded = new Set(positions.holders.map((h) => h.token.toLowerCase()));
  const rows = tokens.tokens.map(toTokenRow).filter((r): r is TokenRow => r !== null).map((r) => ({ ...r, monitored: 1 as const }));
  upsertTokens(db, rows, positions.measuredAt);
  const head = BigInt(Math.max(...positions.holders.map((h) => h.block)) + 1);
  for (const token of recorded) {
    const h = positions.holders.find((x) => x.token.toLowerCase() === token) as Holder;
    const before = BigInt(h.before);
    const after = BigInt(h.after);
    const change = { token: token as Hex, block: BigInt(h.block), timestamp: blockTime(h.block), before, after, kind: classifyChange(before, after, limits.engine.dividend_like_max_pct), logVerified: true, announcedBlock: BigInt(h.block) };
    saveBootstrap(db, token as Hex, BigInt(h.block) - 1000n, head, [change]);
    saveReading(db, { token: token as Hex, block: head, multiplier: after, newUIMultiplier: null, effectiveAt: null }, [], positions.measuredAt);
  }
  // Preview only: one off-chain notice per recorded change, as the agent records it (the feed and /n/<id> have content).
  openNoticeTables(db);
  for (const token of recorded) {
    const [c] = changesFor(db, token as Hex);
    const symbol = rows.find((r) => r.address.toLowerCase() === token)?.symbol ?? token;
    if (c) insertNotice(db, { kind: 3, token: token as Hex, symbol, ref: c.block.toString(), before: c.before.toString(), after: c.after.toString(), block: c.block.toString(), timestamp: c.timestamp, source: "chain" }, "offchain", positions.measuredAt);
  }
  await pollPrices(db, async () => ({ status: 200, body: positions.geckoTerminalMulti.body }), "fixture", [...recorded] as Hex[], priceLimits(limits.engine), measured);

  // Preview only: one weekly report from the recorded pool ticks of the agent's first night (evidence/fixtures).
  seedWeekly(db, fixture("pool-ticks-2026-11-15.json"));
  const compute = async (wallet: Hex): Promise<WalletPosition> => {
    const held = positions.holders.filter((h) => h.holder.toLowerCase() === wallet);
    const out = held.map((h) =>
      tokenPosition(
        {
          token: h.token.toLowerCase() as Hex,
          raw: BigInt(h.raw),
          multiplier: BigInt(h.after),
          newUIMultiplier: null,
          effectiveAt: null,
          changes: changesFor(db, h.token),
          rawBefore: new Map([[BigInt(h.block), BigInt(h.raw)]]),
          price: priceView(db, h.token),
        },
        measured,
      ),
    );
    return { wallet, block: head.toString(), tokens: out, noteKey: "position.notCounted" };
  };
  return buildServer({
    db,
    lookup: walletLookup(limits.lookup, compute),
    walletRetries: limits.web.wallet_retries,
    sampleWallet: limits.web.sampleWallet ?? null,
    liveStrip: limits.web.liveStrip ?? null,
    trust: limits.trust,
    // Mirror contracts on anvil (PEGANG_MIRROR=1): the Base Sepolia relay flow instead of wallet-sent mints.
    flags: local ? { ...flags, mint_ui: true, inbox: true, receipts: !local.mirror, sepolia_relay: local.mirror } : flags,
    feedLimit: limits.web.feed_limit,
    feedGroups: limits.web.feed_groups,
    proofNotice: limits.web.proof_notice_id ?? null,
    explorer: limits.web.source_explorer,
    webDist,
    nowS: () => measured,
    pass: (mintAllowed) => passDeps(db, mintAllowed, local),
    shareIntent: limits.web.share_intent,
    og: { publicUrl: limits.web.public_url, text: ogText() },
    csp: cspHeader(limits.web.csp, [loadConfig<{ rpc: { primary: string } }>("mainnet").rpc.primary, process.env.PEGANG_ANVIL_RPC]),
    inbox: local ? await localInbox(db, local, origin) : undefined,
    relay: local?.mirror ? relayFor(await localRelay(db, local, { projectWallets: [] })) : undefined,
    receipt: local && !local.mirror ? await localReceipts(db, local, passClubs(passReader(local.contracts, 0))) : undefined,
    v1: v1Deps(local?.contracts),
    weekly: weeklyDeps(db),
    // Local requests come from 127.0.0.1, which usage counts leave out: the section shows its empty state here.
    usage: usageFromConfig(openUsageDb(":memory:")),
    club: clubDeps(db, passDeps(db, () => false, local), async () => ({ status: 503, body: null }), {
      local: Boolean(local),
      holders: async (t) => {
        const hit = tokenInfo.tokens[t.toLowerCase()];
        return hit ? parseHolders(hit.body, Math.floor(Date.parse(tokenInfo.measuredAt) / 1000)) : null;
      },
    }),
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const port = Number(process.argv[2] ?? 4321);
  const dist = resolve(process.argv[3] ?? resolve(repo, "apps/web/dist"));
  const app = await previewServer(dist, `http://127.0.0.1:${port}`);
  await app.listen({ port, host: "127.0.0.1" });
  console.log(`preview on http://127.0.0.1:${port}`);
}
