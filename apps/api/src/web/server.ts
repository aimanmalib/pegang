// Read-only HTTP server: JSON under /api and the built web app (PRD 4.8). Pages work without a wallet.
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { isAddress } from "viem";
import type { Db } from "../engine/db.js";
import type { WalletPosition } from "../engine/position-store.js";
import type { Hex } from "../engine/types.js";
import type { LookupResult } from "../wallet/lookup.js";
import { clientResolver, mintBlocked, type TrustConfig } from "./client.js";
import { priceStaleAfterS } from "../engine/price-age.js";
import { priceView } from "../engine/prices.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { registerPassRoutes, type PassDeps } from "../pass/routes.js";
import { ogTags, withOg, type OgText } from "./og.js";
import { miniappTags, registerMiniapp, type MiniappDeps } from "./miniapp.js";
import { registerMiniappNotify, type MiniappNotifyRoutes } from "../miniapp/routes.js";
import { registerNoticeRoutes } from "./notices.js";
import { registerInboxRoutes, type InboxDeps } from "../inbox/routes.js";
import { registerReceiptRoutes } from "../receipt/routes.js";
import { receiptLimits } from "../receipt/setup.js";
import { registerRelayRoutes, type RelayRouteDeps } from "../relay/routes.js";
import type { RelayPublic } from "../relay/setup.js";
import type { ReceiptDeps } from "../receipt/vouchers.js";
import { noticeText } from "./og-text.js";
import { registerWalletFeed, type WalletFeedLimits } from "./wallet-feed.js";
import type { FeedGrouping } from "./feed-groups.js";
import { registerSiteCard, siteCardDeps, type SiteCardDeps } from "./site-card.js";
import { registerV1Routes, type V1Deps } from "../v1/routes.js";
import { registerClubRoutes, type ClubDeps } from "../club/routes.js";
import { registerAskRoutes, type AskRouteDeps } from "../ask/routes.js";
import { registerMcpRoutes, type McpTexts } from "../mcp/routes.js";
import { registerX402, x402Gate, type X402Deps } from "../x402/gate.js";
import { registerWeeklyRoutes, type WeeklyDeps } from "../weekly/routes.js";
import { recordedCounts } from "./record.js";
import { registerSitemapRoutes, type SitemapConfig } from "./sitemap.js";
import { feed, pendingHistory, stats, symbolMap, tokenDetail, tokenList } from "./read.js";
import type { UsageCounter } from "../usage/counter.js";
import type { SepoliaStats } from "./stats-types.js";
import { registerSepoliaMetadata, type SepoliaMetaDeps } from "../sepolia/metadata.js";

export interface WalletRetries {
  count: number;
  base_ms: number;
  max_ms: number;
}

export interface WebDeps {
  db: Db;
  lookup: (ip: string, wallet: Hex) => Promise<LookupResult<WalletPosition>>;
  /** limits.json web.wallet_retries, reported in /api/meta: how the wallet page asks again after a 503 (ADR 0031). */
  walletRetries?: WalletRetries | undefined;
  /** limits.json web.sampleWallet, reported in /api/meta: the public holder the home page offers as a sample (TM3). */
  sampleWallet?: string | null | undefined;
  /** limits.json web.liveStrip, reported in /api/meta: how many latest notices the home page lists and how often it reads /feed.json again (JR4). */
  liveStrip?: LiveStrip | null | undefined;
  trust: TrustConfig;
  flags: { us_block_mint: boolean; mint_ui: boolean; inbox?: boolean; receipts?: boolean; ask?: boolean; sepolia_relay?: boolean; miniapp?: boolean; miniapp_notify?: boolean; x402?: boolean };
  feedLimit: number;
  /** limits.json web.feed_groups: multiplier notices first, routine notices one entry per day on /feed. */
  feedGroups?: FeedGrouping | undefined;
  /** Notice id shown as agent proof on the home page (limits.json web.proof_notice_id); none = no proof block. */
  proofNotice?: number | null;
  explorer: string;
  /** Built web app (apps/web/dist); null serves the API only. */
  webDist: string | null;
  nowS?: () => number;
  /** Pass routes (src/pass); given the per-request mint check built here. */
  pass?: ((mintAllowed: PassDeps["mintAllowed"]) => PassDeps) | undefined;
  /** limits.json web.sitemap: /sitemap.xml and /robots.txt on the public origin (needs og.publicUrl). */
  sitemap?: SitemapConfig | undefined;
  /** Link preview tags; site is the site card (web/site-card.ts), read from config when not given. */
  og?: { publicUrl: string; text: OgText; site?: SiteCardDeps };
  /** X post intent URL (limits.json web.share_intent). */
  shareIntent?: string;
  /** Content-Security-Policy header value for HTML pages (web/csp.ts). */
  csp?: string;
  /** Inbox routes (src/inbox), registered only while flags.inbox is on; given the client IP resolver built here. */
  inbox?: ((ip: InboxDeps["ip"]) => InboxDeps) | undefined;
  /** POST /v1/receipt (src/receipt): needs the inbox session; registered only while flags.receipts is on. */
  receipt?: ReceiptDeps | undefined;
  /** Base Sepolia (testnet) relay (src/relay): needs the inbox session; registered only while flags.inbox and flags.sepolia_relay are on. */
  relay?: ((base: Pick<RelayRouteDeps, "sessions" | "cookie" | "origin" | "ip">) => RelayRouteDeps & { info: RelayPublic }) | undefined;
  /** Public read API (src/v1): limits and the two API documents; the client IP, clock and DB come from here. */
  v1?: Pick<V1Deps, "limits" | "openapi" | "skill" | "bankrSkill"> | undefined;
  /** Club page data (src/club): GET /api/c/<symbol>. */
  club?: ClubDeps | undefined;
  /** Weekly reports (src/weekly): /weekly/<date>.json, /api/weekly, /api/weekly/<date>. */
  weekly?: WeeklyDeps | undefined;
  /** POST /v1/ask (src/ask): registered only while flags.ask is on and the gateway is configured; given the client IP resolver. */
  ask?: ((ip: AskRouteDeps["ip"]) => AskRouteDeps) | undefined;
  /** Public read-only MCP server at POST /mcp (src/mcp; texts from content/api/mcp.json); needs v1. */
  mcp?: McpTexts | undefined;
  /** Usage counts (usage/counter.ts, KP28): fed from every answered request, shown on /api/stats and /v1/stats. */
  usage?: UsageCounter | undefined;
  /** Base Sepolia (testnet) counts (sepolia/stats.ts), shown on /api/stats and /v1/stats apart from usage and mainnet counts. */
  sepolia?: (() => SepoliaStats) | undefined;
  /** Per wallet feeds /w/<address>/feed.* (wallet-feed.ts): limits.json web.wallet_feed and the Sepolia follows reader. */
  walletFeed?: { limits: WalletFeedLimits; followed?: ((wallet: string) => string[]) | undefined } | undefined;
  /** Base Sepolia (testnet) Holder Pass metadata at /api/pass/sepolia/<id> (sepolia/metadata.ts). */
  sepoliaMeta?: SepoliaMetaDeps | undefined;
  /** Optional x402 payment past the free limit on GET /v1/* and POST /mcp (src/x402, ADR 0064): only while flags.x402 is on; needs v1. */
  x402?: Pick<X402Deps, "config" | "texts" | "facilitator"> | undefined;
  /** Base App / Farcaster mini app (web/miniapp.ts): manifest, 3:2 embed card and fc:miniapp tags, only while flags.miniapp is on. */
  miniapp?: MiniappDeps | undefined;
  /** Mini app notification routes (miniapp/routes.ts), only while flags.miniapp and flags.miniapp_notify are on. */
  miniappNotify?: Omit<MiniappNotifyRoutes, "ip"> | undefined;
}

const HTML_HEADERS = { "cache-control": "no-cache, no-transform", "content-type": "text/html; charset=utf-8" };
const noStore = (reply: FastifyReply) => reply.header("cache-control", "no-store");

/** Home page live notice strip (limits.json web.liveStrip, JR4). */
export interface LiveStrip {
  count: number;
  refresh_s: number;
  retry_s: number;
}

export async function buildServer(d: WebDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, trustProxy: false });
  const client = clientResolver(d.trust);
  const nowS = d.nowS ?? (() => Math.floor(Date.now() / 1000));
  const who = (req: { socket: { remoteAddress?: string | undefined }; headers: Record<string, string | string[] | undefined> }) =>
    client(req.socket.remoteAddress ?? "", req.headers);

  const usage = d.usage;
  if (usage) app.addHook("onResponse", async (req, reply) => usage.record({ method: req.method, url: req.url, ip: who(req).ip, headers: req.headers }, reply.statusCode));

  const publicUrl = d.og?.publicUrl ?? "";
  const gate = d.flags.x402 && d.x402 && d.v1 ? x402Gate() : null;
  if (d.v1) registerV1Routes(app, { ...d.v1, db: d.db, ip: (req) => who(req).ip, nowS, publicUrl, explorer: d.explorer, x402: gate ?? undefined });

  const receiptsOn = Boolean(d.flags.inbox && d.inbox && d.flags.receipts && d.receipt);
  const relayOn = Boolean(d.flags.inbox && d.inbox && d.flags.sepolia_relay && d.relay);
  const liveStrip = d.liveStrip ? { count: d.liveStrip.count, refresh_s: d.liveStrip.refresh_s, retry_s: d.liveStrip.retry_s } : null;
  const retries = d.walletRetries ? { count: d.walletRetries.count, base_ms: d.walletRetries.base_ms, max_ms: d.walletRetries.max_ms } : null;
  const notifyOn = Boolean(d.flags.miniapp && d.miniapp && d.flags.miniapp_notify && d.miniappNotify);
  if (notifyOn && d.miniappNotify) registerMiniappNotify(app, { ...d.miniappNotify, ip: (req) => who(req).ip });
  app.get("/api/meta", async (req, reply) => {
    const c = who(req);
    noStore(reply);
    return { mintNotice: mintBlocked(c.country, d.trust, d.flags.us_block_mint), mintUi: d.flags.mint_ui, explorer: d.explorer, publicUrl: d.og?.publicUrl ?? null, shareIntent: d.shareIntent ?? null, inbox: Boolean(d.flags.inbox && d.inbox), receipts: receiptsOn, ask: Boolean(d.flags.ask && d.ask), relay: relayOn, walletRetries: retries, sampleWallet: d.sampleWallet ?? null, liveStrip, priceStaleAfterS: priceStaleAfterS(), miniapp: Boolean(d.flags.miniapp && d.miniapp), miniappNotify: notifyOn };
  });

  app.get("/api/health", async (_req, reply) => {
    noStore(reply);
    const row = d.db.prepare("SELECT COUNT(*) AS n FROM tokens").get() as { n: number };
    return { status: "ok", tokens: row.n };
  });

  app.get("/api/stats", async () => stats(d.db, d.proofNotice, usage?.summary() ?? null, d.sepolia?.() ?? null, nowS()));
  app.get("/api/tokens", async () => tokenList(d.db, nowS()));
  app.get("/api/feed", async () => feed(d.db, d.feedLimit));

  app.get<{ Params: { symbol: string } }>("/api/t/:symbol", async (req, reply) => {
    const t = tokenDetail(d.db, req.params.symbol, nowS());
    if (!t) return reply.code(404).send({ error: "unknown_token" });
    return t;
  });

  const wallet = async (req: FastifyRequest<{ Params: { address: string } }>, reply: FastifyReply) => {
    reply.header("x-robots-tag", "noindex");
    noStore(reply);
    const address = req.params.address;
    if (!isAddress(address, { strict: false })) return reply.code(400).send({ error: "invalid_address" });
    let result: LookupResult<WalletPosition>;
    try {
      result = await d.lookup(who(req).ip, address as Hex);
    } catch {
      // walletLookup answers "unavailable" itself (with Retry-After); this only guards other lookup implementations.
      return reply.code(503).send({ error: "unavailable" });
    }
    if (result.status === "limited") {
      return reply.code(429).header("retry-after", String(result.retryAfterS)).send({ error: "limited", retryAfterS: result.retryAfterS });
    }
    if (result.status === "unavailable") {
      // `retries` lets the page retry even when /api/meta has not answered yet (the 503 can come back first).
      return reply.code(503).header("retry-after", String(result.retryAfterS)).send({ error: "unavailable", retryAfterS: result.retryAfterS, ...(retries ? { retries } : {}) });
    }
    const held = result.value.tokens.map((t) => t.token.toLowerCase());
    const all = symbolMap(d.db);
    const symbols = Object.fromEntries(held.filter((a) => all[a]).map((a) => [a, all[a]]));
    const prices = Object.fromEntries(held.map((a) => [a, priceView(d.db, a as Hex, nowS())]));
    return { ...result.value, ...(result.stale ?? {}), symbols, prices, pendingTokens: pendingHistory(d.db) };
  };
  app.get("/api/w/:address", wallet);
  if (d.v1) app.get("/v1/wallet/:address", wallet);

  const site = d.og ? (d.og.site ?? siteCardDeps(d.og.publicUrl)) : null;
  if (site) registerSiteCard(app, site);
  const mini = d.flags.miniapp && d.miniapp ? d.miniapp : null;
  if (mini) {
    registerMiniapp(app, mini);
    const e = mini.config.embed;
    if (site) registerSiteCard(app, { ...site, limits: { ...site.limits, image_path: e.image_path, width: e.width, height: e.height } });
  }
  if (d.og && d.sitemap) registerSitemapRoutes(app, { ...d.sitemap, db: d.db, publicUrl: d.og.publicUrl });
  if (d.og) registerNoticeRoutes(app, { db: d.db, limit: d.feedLimit, publicUrl: d.og.publicUrl, explorer: d.explorer, text: noticeText(), grouping: d.feedGroups });
  if (d.og && d.walletFeed) {
    const wf = d.walletFeed;
    registerWalletFeed(app, { db: d.db, publicUrl: d.og.publicUrl, explorer: d.explorer, text: noticeText(), limits: wf.limits, followed: wf.followed, held: d.lookup, ip: (req) => who(req).ip });
  }

  if (d.club) registerClubRoutes(app, d.club);
  if (d.weekly) registerWeeklyRoutes(app, d.weekly);
  if (d.pass) {
    const pass = d.pass((req) => d.flags.mint_ui && !mintBlocked(who(req).country, d.trust, d.flags.us_block_mint));
    registerPassRoutes(app, { ...pass, recorded: pass.recorded ?? (() => recordedCounts(d.db)), usage: usage ? () => usage.summary() : undefined, sepolia: d.sepolia });
  }

  if (d.flags.inbox && d.inbox) {
    const ip = (req: FastifyRequest) => who(req).ip;
    const inbox = d.inbox(ip);
    registerInboxRoutes(app, inbox);
    if (receiptsOn && d.receipt) {
      registerReceiptRoutes(app, { db: d.db, sessions: inbox.sessions, cookie: inbox.limits.cookie, origin: inbox.origin, receipt: d.receipt, limits: receiptLimits(), ip, nowS: inbox.nowS });
    }
    if (relayOn && d.relay) {
      const relay = d.relay({ sessions: inbox.sessions, cookie: inbox.limits.cookie, origin: inbox.origin, ip });
      const mintAllowed = (req: FastifyRequest) => d.flags.mint_ui && !mintBlocked(who(req).country, d.trust, d.flags.us_block_mint);
      app.get("/api/pass/sepolia/config", async (req, reply) => {
        noStore(reply);
        return { live: true, mode: "sepolia", ...relay.info, mintAllowed: mintAllowed(req) };
      });
      registerRelayRoutes(app, relay);
    }
  }

  if (d.sepoliaMeta) registerSepoliaMetadata(app, d.sepoliaMeta);
  const askRoute = d.flags.ask && d.ask ? d.ask((req) => who(req).ip) : null;
  if (askRoute) registerAskRoutes(app, askRoute);
  if (d.v1 && d.mcp) registerMcpRoutes(app, { texts: d.mcp, perMinute: d.v1.limits.per_ip_per_minute, ip: (req) => who(req).ip, nowS, askOrigin: askRoute?.origin ?? null, usage, x402: gate ?? undefined });
  // After the /v1 and /mcp limiter hooks, so a request is marked before the payment hook looks at it.
  if (gate && d.x402 && d.v1)
    registerX402(app, gate, {
      ...d.x402,
      freePerMinute: d.v1.limits.per_ip_per_minute,
      publicUrl,
      onSettled: (payer, req) => {
        if (payer && usage?.isProjectWallet(payer)) return;
        usage?.add("x402_settled", { ip: who(req).ip, headers: req.headers });
      },
    });

  app.all("/api/*", async (_req, reply) => reply.code(404).send({ error: "not_found" }));
  app.all("/v1/*", async (_req, reply) => reply.code(404).send({ error: "not_found" }));

  if (d.webDist) {
    await app.register(fastifyStatic, {
      root: d.webDist,
      wildcard: true,
      index: false,
      cacheControl: false,
      setHeaders: (res, path) => {
        // Hashed build assets and versioned media (a new clip gets a new file name) are cached for a year. A cacheable video also
        // lets Cloudflare answer Range requests with 206, which Safari needs to play it; a revalidated one comes back as 200.
        if (path.includes("/assets/") || path.includes("/media/")) res.setHeader("cache-control", "public, max-age=31536000, immutable, no-transform");
        else {
          res.setHeader("cache-control", HTML_HEADERS["cache-control"]);
          if (d.csp && path.endsWith(".html")) res.setHeader("content-security-policy", d.csp);
        }
      },
    });
    const dist = d.webDist;
    let index: string | null = null;
    const page = (url: string, reply: FastifyReply) => {
      if (url.startsWith("/w/")) reply.header("x-robots-tag", "noindex");
      if (d.csp) reply.header("content-security-policy", d.csp);
      const og = d.og && site ? ogTags(url, d.og.publicUrl, d.og.text, site.limits) : null;
      const tags = og === null ? null : og + (mini ? miniappTags(mini, url) : "");
      if (!tags) return reply.headers(HTML_HEADERS).sendFile("index.html");
      index ??= readFileSync(join(dist, "index.html"), "utf8");
      return reply.headers(HTML_HEADERS).send(withOg(index, tags));
    };
    app.get("/", (req, reply) => page(req.url, reply));
    app.setNotFoundHandler((req, reply) => {
      if ((req.method !== "GET" && req.method !== "HEAD") || req.url.startsWith("/assets/") || req.url.startsWith("/.well-known/")) return reply.code(404).send({ error: "not_found" });
      return page(req.url, reply);
    });
  }
  return app;
}
