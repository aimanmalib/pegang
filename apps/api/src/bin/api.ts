// pegang-api process: read-only HTTP server over the engine database (opened read-only) plus live wallet positions.
// Wallet archive balances are held briefly in memory only (ADR 0019). Listens on PORT (default 8080).
import type { FeedGrouping } from "../web/feed-groups.js";
import type { WalletFeedLimits } from "../web/wallet-feed.js";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig } from "../config.js";
import { monitoredTokens } from "../engine/db.js";
import { engineConfig, loadEngineSettings } from "../engine/index.js";
import { memoryBalanceCache, type BalanceCacheLimits } from "../engine/balance-cache.js";
import { archivedBalance, walletPosition } from "../engine/position-store.js";
import type { Hex } from "../engine/types.js";
import { walletLookup, type LookupLimits } from "../wallet/lookup.js";
import type { TrustConfig } from "../web/client.js";
import { buildServer, type LiveStrip, type WalletRetries } from "../web/server.js";
import { v1Deps } from "../v1/setup.js";
import { passDeps } from "../pass/setup.js";
import { clubDeps } from "../club/setup.js";
import { weeklyDeps } from "../weekly/setup.js";
import { ogText } from "../web/og-text.js";
import { cspHeader, type CspDirectives } from "../web/csp.js";
import { miniappDeps, withMiniappFrames } from "../web/miniapp.js";
import { headBlock } from "../engine/rpc.js";
import { chainVerifier, inboxDeps, passClubs, rpcClient } from "../inbox/setup.js";
import { openSessionDb } from "../inbox/session.js";
import { attesterSigner } from "../receipt/attester.js";
import { receiptDeps } from "../receipt/setup.js";
import { openRelayDb, RelayStore } from "../relay/store.js";
import { relayRoutes, sepoliaParts } from "../relay/setup.js";
import { symbolMap } from "../web/read.js";
import type { SitemapConfig } from "../web/sitemap.js";
import { answerDeps, askConfig, envChat } from "../ask/setup.js";
import { miniappNotify } from "../miniapp/setup.js";
import { MiniappStore, openMiniappDb } from "../miniapp/store.js";
import { mcpTexts } from "../mcp/routes.js";
import { x402Config, x402Texts } from "../x402/config.js";
import { tokenEvents, tokenInfo } from "../ask/events.js";
import { openUsageDb } from "../usage/counter.js";
import { usageFromConfig } from "../usage/setup.js";
import { openIndexDb, SepoliaIndex } from "../sepolia/index-store.js";
import { sepoliaStatsSource } from "../sepolia/stats.js";
import { legacyApiDbPath, miniappDbPath, relayDbPath, sepoliaIndexDbPath, sessionDbPath, usageDbPath, dataDir, engineDbPath, httpGet, log, removeLegacyApiDb, openEngineReadOnly, productionReaders } from "./runtime.js";

const limits = loadConfig<{ trust: TrustConfig; lookup: LookupLimits & BalanceCacheLimits; web: { wallet_retries: WalletRetries; sampleWallet?: string | null; liveStrip?: LiveStrip | null; feed_limit: number; wallet_feed: WalletFeedLimits; feed_groups?: FeedGrouping; proof_notice_id?: number | null; source_explorer: string; engine_wait_s: number; public_url: string; sitemap: SitemapConfig; share_intent: string; csp: CspDirectives } }>("limits");
const flags = loadConfig<{ us_block_mint: boolean; mint_ui: boolean; inbox: boolean; receipts: boolean; ask: boolean; sepolia_relay: boolean; miniapp?: boolean; miniapp_notify?: boolean; x402?: boolean }>("flags");
// Base App / Farcaster mini app (J2g): manifest, embed tags and the frame-ancestors opening exist only while flags.miniapp is on.
const miniapp = flags.miniapp ? miniappDeps(limits.web.public_url, Boolean(flags.miniapp_notify)) : undefined;
const { mainnet, limits: engineLimits } = loadEngineSettings();
const cfg = engineConfig(mainnet, engineLimits);
const { wallet: readers } = productionReaders(mainnet);

mkdirSync(dataDir(), { recursive: true });
const db = await openEngineReadOnly(engineDbPath(), limits.web.engine_wait_s);
const removed = removeLegacyApiDb(legacyApiDbPath());
if (removed.length > 0) log("legacy_cache_removed", { files: removed.length });
const cache = memoryBalanceCache(limits.lookup);
const sessionDb = openSessionDb(sessionDbPath());
// Usage counts only (no address, IP or user agent), in a file of its own (usage/counter.ts, ADR 0033).
const usageDb = openUsageDb(usageDbPath());
const passFor = passDeps(db, () => false);

const archiveAt = async (w: Hex, t: Hex, b: bigint | null) => archivedBalance(cache, readers.archive, cfg, w, t, b ?? (await headBlock(readers.head)));
// Receipts need the pass on chain and the attester key in the container environment (never logged, never on disk here).
const signer = flags.receipts ? attesterSigner(process.env.PEGANG_ATTESTER_KEY, loadConfig<{ wallets: { attester: Hex } }>("mainnet").wallets.attester) : null;
if (flags.receipts && !signer) log("receipts_off", { reason: "attester key missing or not the configured attester" });
const receipt =
  signer && passFor.reader
    ? receiptDeps({ db, client: rpcClient([mainnet.rpc.primary, ...mainnet.rpc.fallbacks]), contracts: passFor.reader.contracts, clubs: passClubs(passFor.reader), balanceAt: archiveAt, sign: signer })
    : undefined;

// Base Sepolia (testnet) relay: flags.sepolia_relay, the contracts in config/sepolia.json and the Sepolia attester key in the
// container environment (never logged). Relay records live in relay.db.
const relayDb = flags.sepolia_relay ? openRelayDb(relayDbPath()) : null;
const relayParts = relayDb
  ? sepoliaParts({
      key: process.env.PEGANG_SEPOLIA_ATTESTER_KEY,
      store: new RelayStore(relayDb),
      db,
      mainnet: rpcClient([mainnet.rpc.primary, ...mainnet.rpc.fallbacks]),
      mainnetChainId: loadConfig<{ chainId: number }>("mainnet").chainId,
      mainnetRpc: mainnet.rpc.primary,
      candidates: () => Object.entries(symbolMap(db)).map(([address, s]) => ({ address: address as Hex, symbol: s.symbol })),
      balanceAt: (w, t, b) => archiveAt(w, t, b),
    })
  : null;
if (relayParts && "off" in relayParts) log("relay_off", { reason: relayParts.off });

// Base Sepolia (testnet) counts for /stats and /v1/stats from the mirror contracts' logs, synced on a timer (SP5).
const indexDb = openIndexDb(sepoliaIndexDbPath());
const sepolia = sepoliaStatsSource((d) => new SepoliaIndex(indexDb, `${d.agent}:${d.pass}`.toLowerCase(), d.projectWallets.map((w) => w.address)));
const sepoliaMetaCacheS = loadConfig<{ pass: { cache_s: number } }>("limits").pass.cache_s;
if (sepolia) {
  void sepolia.sync();
  setInterval(() => void sepolia.sync(), sepolia.syncS * 1000).unref();
}

// Tanya Pegang needs flags.ask and the gateway address and key in the container environment (never logged).
const ask = askConfig();
const chat = flags.ask ? envChat(ask) : null;
if (flags.ask && !chat) log("ask_off", { reason: "PEGANG_LLM_BASE_URL or PEGANG_LLM_API_KEY missing" });

// Mini app notifications (J2m, ADR 0067): fid, host token and followed tokens in miniapp.db; flags.miniapp_notify.
const miniappDb = miniapp && flags.miniapp_notify ? openMiniappDb(miniappDbPath()) : null;
const notify = miniappDb
  ? miniappNotify({ engine: db, store: new MiniappStore(miniappDb), publicUrl: limits.web.public_url, tokens: () => symbolMap(db), log })
  : null;

const compute = (w: Hex) => walletPosition(db, readers, cfg, w, monitoredTokens(db), Math.floor(Date.now() / 1000), cache);
const app = await buildServer({
  db,
  lookup: walletLookup(limits.lookup, compute),
  walletRetries: limits.web.wallet_retries,
  sampleWallet: limits.web.sampleWallet ?? null,
  liveStrip: limits.web.liveStrip ?? null,
  trust: limits.trust,
  flags,
  feedLimit: limits.web.feed_limit,
  feedGroups: limits.web.feed_groups,
  proofNotice: limits.web.proof_notice_id ?? null,
  explorer: limits.web.source_explorer,
  webDist: process.env.PEGANG_WEB_DIST ? resolve(process.env.PEGANG_WEB_DIST) : null,
  pass: (mintAllowed) => passDeps(db, mintAllowed),
  shareIntent: limits.web.share_intent,
  sitemap: limits.web.sitemap,
  og: { publicUrl: limits.web.public_url, text: ogText() },
  csp: cspHeader(miniapp ? withMiniappFrames(limits.web.csp, miniapp.config.frame_ancestors, miniapp.config.webhook_path && miniapp.config.notify ? [miniapp.config.notify.quick_auth.origin] : []) : limits.web.csp, [mainnet.rpc.primary]),
  miniapp,
  miniappNotify: notify?.routes,
  inbox: (ip) =>
    inboxDeps({
      db,
      sessionDb,
      origin: new URL(limits.web.public_url).origin,
      chainId: loadConfig<{ chainId: number }>("mainnet").chainId,
      verify: chainVerifier(rpcClient([mainnet.rpc.primary, ...mainnet.rpc.fallbacks])),
      briefing: {
        clubs: passClubs(passFor.reader),
        balanceAt: archiveAt,
      },
      ip,
    }),
  receipt,
  relay: relayParts && !("off" in relayParts) ? (base) => relayRoutes(relayParts, base) : undefined,
  v1: v1Deps(),
  mcp: mcpTexts(),
  x402: flags.x402 ? { config: x402Config(), texts: x402Texts() } : undefined,
  club: clubDeps(db, passFor, httpGet),
  weekly: weeklyDeps(db),
  usage: usageFromConfig(usageDb),
  sepolia: sepolia ? sepolia.stats : undefined,
  walletFeed: { limits: limits.web.wallet_feed, followed: sepolia ? sepolia.followed : undefined },
  sepoliaMeta: sepolia
    ? { client: sepolia.client, pass: sepolia.deployment.pass, explorer: sepolia.deployment.explorer, publicUrl: limits.web.public_url, imagePath: loadConfig<{ web: { og: { image_path: string } } }>("limits").web.og.image_path, cacheS: sepoliaMetaCacheS }
    : undefined,
  ask: chat
    ? (ip) => ({
        answer: answerDeps(ask, chat, {
          wallet: async (a) => compute(a as Hex),
          token: (s) => tokenInfo(db, s, Math.floor(Date.now() / 1000)),
          events: (s) => tokenEvents(db, s, Math.floor(Date.now() / 1000), ask.events_notices),
        }),
        limits: ask,
        origin: new URL(limits.web.public_url).origin,
        ip,
        // No Holder Pass exists before the contracts are on chain; P2d wires the pass check through the inbox session.
        hasPass: async () => false,
        log,
      })
    : undefined,
});
const port = Number(process.env.PORT ?? 8080);
await app.listen({ port, host: process.env.HOST ?? "0.0.0.0" });
log("api_started", { port });
notify?.start();

const shutdown = async () => {
  await app.close();
  db.close();
  sessionDb.close();
  usageDb.close();
  relayDb?.close();
  indexDb.close();
  miniappDb?.close();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
