import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { openDb, saveBootstrap, saveReading, upsertTokens } from "../../src/engine/db.js";
import type { WalletPosition } from "../../src/engine/position-store.js";
import type { Hex } from "../../src/engine/types.js";
import { walletLookup, type LookupLimits } from "../../src/wallet/lookup.js";
import { clientResolver, mintBlocked, type TrustConfig } from "../../src/web/client.js";
import { buildServer, type LiveStrip } from "../../src/web/server.js";
import { ogText } from "../../src/web/og-text.js";

const trust = loadConfig<{ trust: TrustConfig }>("limits").trust;
const lookupLimits = loadConfig<{ lookup: LookupLimits }>("limits").lookup;
const TOKEN = "0xb20000000000000000000078ee7ce2fe4908108c" as Hex;
const WALLET = "0x8e740d5fa742b763cd82159894b9919ed57e4f70" as Hex;
const CF = "162.158.1.1";

function seeded() {
  const db = openDb(":memory:");
  upsertTokens(
    db,
    [{ address: TOKEN, symbol: "NVDAc", name: "Fixture Corp", decimals: 8, first_mint_date: null, api_multiplier: null, nav_price: null, nav_price_updated_at: null, paused_features: null, monitored: 1 }],
    "2026-11-15T00:00:00Z",
  );
  const change = { token: TOKEN, block: 100n, timestamp: 1000, before: 10n ** 18n, after: 10n ** 18n + 5n * 10n ** 14n, kind: "distribution" as const, logVerified: true };
  saveBootstrap(db, TOKEN, 50n, 120n, [change]);
  saveReading(db, { token: TOKEN, block: 130n, multiplier: change.after, newUIMultiplier: 2n * 10n ** 18n, effectiveAt: 5000n }, [], "2026-11-15T00:00:00Z");
  return db;
}

const held = { token: TOKEN, raw: "100000000", units: "1.0005", dividendUnits: "0.0005", eventsHeld: 1, distributions: 1, ratioChanges: 0, pending: null, price: null, valueUsd: null, dividendValueUsd: null, historyUnavailable: false };
const position = (w: Hex): WalletPosition => ({ wallet: w, block: "130", tokens: [held], noteKey: "position.notCounted" });

const dist = mkdtempSync(join(tmpdir(), "pegang-web-"));
writeFileSync(join(dist, "index.html"), "<!doctype html><head><title>t</title></head>");
mkdirSync(join(dist, "media"));
writeFileSync(join(dist, "media", "clip-v2.mp4"), Buffer.alloc(1000, 7));
afterAll(() => rmSync(dist, { recursive: true, force: true }));

async function server(over: Partial<Parameters<typeof buildServer>[0]> = {}) {
  return buildServer({
    db: seeded(),
    lookup: walletLookup({ ...lookupLimits, per_ip_per_minute: 2, cache_s: 60 }, async (w) => position(w)),
    trust,
    flags: { us_block_mint: true, mint_ui: false },
    feedLimit: 10,
    explorer: "https://example.invalid",
    webDist: dist,
    nowS: () => 2000,
    ...over,
  });
}

describe("client resolver", () => {
  const resolve = clientResolver(trust);
  it("trusts cf headers only through a local proxy whose hop is Cloudflare", () => {
    const h = { "x-forwarded-for": `9.9.9.9, ${CF}`, "cf-connecting-ip": "203.0.113.7", "cf-ipcountry": "us" };
    expect(resolve("172.18.0.5", h)).toEqual({ ip: "203.0.113.7", country: "US", viaCloudflare: true });
  });
  it("ignores spoofed cf headers from a direct peer", () => {
    const h = { "cf-connecting-ip": "203.0.113.7", "cf-ipcountry": "US" };
    expect(resolve("198.51.100.2", h)).toEqual({ ip: "198.51.100.2", country: null, viaCloudflare: false });
  });
  it("ignores cf headers when the proxy hop is not Cloudflare", () => {
    const h = { "x-forwarded-for": "198.51.100.9", "cf-connecting-ip": "203.0.113.7", "cf-ipcountry": "US" };
    expect(resolve("::ffff:172.18.0.5", h)).toEqual({ ip: "198.51.100.9", country: null, viaCloudflare: false });
  });
  it("blocks mint only for listed countries with the flag on", () => {
    expect(mintBlocked("US", trust, true)).toBe(true);
    expect(mintBlocked("US", trust, false)).toBe(false);
    expect(mintBlocked("MY", trust, true)).toBe(false);
    expect(mintBlocked(null, trust, true)).toBe(false);
  });
});

describe("web server", () => {
  it("serves token detail with history, pending update and block", async () => {
    const app = await server();
    const r = await app.inject("/api/t/nvdac");
    expect(r.statusCode).toBe(200);
    const t = r.json();
    expect(t.symbol).toBe("NVDAc");
    expect(t.readBlock).toBe("130");
    expect(t.changes).toHaveLength(1);
    expect(t.changes[0]).toMatchObject({ block: "100", kind: "distribution" });
    expect(t.pending).toEqual({ newMultiplier: (2n * 10n ** 18n).toString(), effectiveAt: 5000 });
    expect((await app.inject("/api/t/NOPE")).statusCode).toBe(404);
  });

  it("lists tokens, feed and stats", async () => {
    const app = await server();
    expect((await app.inject("/api/tokens")).json()).toHaveLength(1);
    expect((await app.inject("/api/feed")).json()[0]).toMatchObject({ symbol: "NVDAc", block: "100" });
    expect((await app.inject("/api/stats")).json()).toMatchObject({ tokensMonitored: 1, distributions: 1, latestBlock: "130", passHolders: null });
  });

  it("validates addresses, marks wallet pages noindex and applies the per-IP limit", async () => {
    const app = await server();
    expect((await app.inject("/api/w/0x123")).statusCode).toBe(400);
    const ok = await app.inject(`/api/w/${WALLET}`);
    expect(ok.statusCode).toBe(200);
    expect(ok.headers["x-robots-tag"]).toBe("noindex");
    expect(ok.json().symbols).toEqual({ [TOKEN]: { symbol: "NVDAc", name: "Fixture Corp" } });
    expect(ok.json().prices[TOKEN]).toMatchObject({ gap: null });
    expect(ok.json().pendingTokens).toBe(0);
    await app.inject(`/api/w/${WALLET}`);
    const limited = await app.inject(`/api/w/${WALLET}`);
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("counts monitored tokens whose history is not read yet, and reports health", async () => {
    const db = seeded();
    const other = "0xb2000000000000000000000000000000000000aa" as Hex;
    upsertTokens(
      db,
      [{ address: other, symbol: "AAPLc", name: "Fixture Two", decimals: 8, first_mint_date: null, api_multiplier: null, nav_price: null, nav_price_updated_at: null, paused_features: null, monitored: 1 }],
      "2026-11-15T00:00:00Z",
    );
    const app = await server({ db });
    expect((await app.inject(`/api/w/${WALLET}`)).json().pendingTokens).toBe(1);
    const health = await app.inject("/api/health");
    expect(health.json()).toEqual({ status: "ok", tokens: 2 });
    expect(health.headers["cache-control"]).toBe("no-store");
  });

  it("returns 503 when the chain read fails", async () => {
    const app = await server({ lookup: async () => Promise.reject(new Error("rpc down")) });
    expect((await app.inject(`/api/w/${WALLET}`)).statusCode).toBe(503);
  });

  it("reports the wallet retry policy in /api/meta without config comments", async () => {
    const app = await server({ walletRetries: { $comment: "x", count: 2, base_ms: 10, max_ms: 20 } as never });
    expect((await app.inject("/api/meta")).json().walletRetries).toEqual({ count: 2, base_ms: 10, max_ms: 20 });
    expect((await (await server()).inject("/api/meta")).json().walletRetries).toBeNull();
  });

  it("reports the configured sample wallet in /api/meta, null when none is set (TM3)", async () => {
    const app = await server({ sampleWallet: WALLET });
    expect((await app.inject("/api/meta")).json().sampleWallet).toBe(WALLET);
    expect((await (await server()).inject("/api/meta")).json().sampleWallet).toBeNull();
  });

  it("reports only the live strip values in /api/meta, null when none is set (JR4)", async () => {
    const strip = { $comment: "not served", count: 3, refresh_s: 30, retry_s: 5 } as unknown as LiveStrip;
    expect((await (await server({ liveStrip: strip })).inject("/api/meta")).json().liveStrip).toEqual({ count: 3, refresh_s: 30, retry_s: 5 });
    expect((await (await server()).inject("/api/meta")).json().liveStrip).toBeNull();
  });

  it("answers 503 with Retry-After when every host fails and no good read exists (ADR 0031)", async () => {
    const app = await server({ lookup: walletLookup(lookupLimits, async () => Promise.reject(new Error("every host failed"))) });
    const res = await app.inject(`/api/w/${WALLET}`);
    expect(res.statusCode).toBe(503);
    expect(res.headers["retry-after"]).toBe(String(lookupLimits.retry_after_s));
    expect(res.json()).toEqual({ error: "unavailable", retryAfterS: lookupLimits.retry_after_s });
    const told = await (await server({ walletRetries: { count: 2, base_ms: 10, max_ms: 20 }, lookup: walletLookup(lookupLimits, async () => Promise.reject(new Error("down"))) })).inject(`/api/w/${WALLET}`);
    expect(told.json().retries).toEqual({ count: 2, base_ms: 10, max_ms: 20 });
  });

  it("serves the last good read with stale and asOfBlock when every host fails later (ADR 0031)", async () => {
    let now = 1_000_000;
    let down = false;
    const lookup = walletLookup(lookupLimits, async (w) => (down ? Promise.reject(new Error("every host failed")) : position(w)), () => now);
    const app = await server({ lookup });
    const first = (await app.inject(`/api/w/${WALLET}`)).json();
    expect(first.stale).toBeUndefined();
    down = true;
    now += lookupLimits.cache_s * 1000;
    const res = await app.inject(`/api/w/${WALLET}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ stale: true, asOfBlock: first.block, asOf: new Date(1_000_000).toISOString(), tokens: first.tokens });
  });

  it("reports the mint notice only for trusted US visitors", async () => {
    const app = await server();
    const us = { "x-forwarded-for": CF, "cf-connecting-ip": "203.0.113.7", "cf-ipcountry": "US" };
    const viaProxy = await app.inject({ url: "/api/meta", headers: us, remoteAddress: "172.18.0.5" });
    expect(viaProxy.json().mintNotice).toBe(true);
    const direct = await app.inject({ url: "/api/meta", headers: us, remoteAddress: "198.51.100.2" });
    expect(direct.json().mintNotice).toBe(false);
  });

  it("serves the app shell for page routes with no-transform and noindex on wallet pages", async () => {
    const app = await server();
    const home = await app.inject("/");
    expect(home.statusCode).toBe(200);
    expect(home.headers["cache-control"]).toContain("no-transform");
    const w = await app.inject(`/w/${WALLET}`);
    expect(w.statusCode).toBe(200);
    expect(w.headers["x-robots-tag"]).toBe("noindex");
    for (const url of ["/", "/t/NVDAc", "/tokens", "/feed", "/about"]) expect((await app.inject(url)).headers["x-robots-tag"]).toBeUndefined();
    expect((await app.inject("/api/nothing")).statusCode).toBe(404);
    expect((await app.inject("/assets/missing.js")).statusCode).toBe(404);
  });

  it("serves versioned media as cacheable with byte ranges, so a cached clip still answers Range with 206 (Safari plays only that)", async () => {
    const app = await server();
    const r = await app.inject({ url: "/media/clip-v2.mp4", headers: { range: "bytes=0-99" } });
    expect(r.statusCode).toBe(206);
    expect(r.headers["content-range"]).toBe("bytes 0-99/1000");
    expect(r.headers["cache-control"]).toBe("public, max-age=31536000, immutable, no-transform");
    expect(r.rawPayload.length).toBe(100);
  });

  it("keeps the app shell indexable: only wallet pages carry noindex (PRD 4.5), so the shell has no robots meta", () => {
    const shell = readFileSync(fileURLToPath(new URL("../../../web/index.html", import.meta.url)), "utf8");
    expect(shell).not.toMatch(/<meta[^>]+name="robots"/i);
  });

  it("sends the Content-Security-Policy on every HTML page and not on JSON", async () => {
    const csp = "default-src 'self'; script-src 'self'";
    const app = await server({ csp });
    for (const url of ["/", `/w/${WALLET}`, "/t/NVDAc", "/pass"]) expect((await app.inject(url)).headers["content-security-policy"]).toBe(csp);
    expect((await app.inject("/api/stats")).headers["content-security-policy"]).toBeUndefined();
  });

  it("answers HEAD on page routes (wallet SDKs check the page headers)", async () => {
    const app = await server();
    expect((await app.inject({ method: "HEAD", url: "/pass" })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/pass" })).statusCode).toBe(404);
    expect((await app.inject("/v1/stats")).json()).toEqual({ error: "not_found" });
  });

  it("injects the pass card on /p, the token title on /t and the site card elsewhere, and reports share settings in meta", async () => {
    const og = { publicUrl: "https://example.test", text: { passTitle: "Holder Pass on Pegang", tokenTitle: "{symbol} on Pegang", description: "d", siteName: "S", siteTitle: "Site", siteImageAlt: "alt" } };
    const app = await server({ og, shareIntent: "https://x.com/intent/post" });
    const p = (await app.inject(`/p/${WALLET}`)).body;
    expect(p).toContain(`<meta property="og:image" content="https://example.test/card/p/${WALLET.toLowerCase()}.png">`);
    expect((await app.inject("/t/NVDAc")).body).toContain('content="NVDAc on Pegang"');
    expect((await app.inject("/tokens")).body).toContain('<meta property="og:image" content="https://example.test/og/site.png">');
    expect((await app.inject("/api/meta")).json()).toMatchObject({ publicUrl: "https://example.test", shareIntent: "https://x.com/intent/post" });
  });

  it("keeps POST /v1/receipt off while flags.receipts is off (K5 kill switch)", async () => {
    const app = await server();
    expect((await app.inject("/api/meta")).json()).toMatchObject({ receipts: false });
    expect((await app.inject({ method: "POST", url: "/v1/receipt", payload: {} })).statusCode).toBe(404);
  });
});

describe("per wallet feed through the full server (J2l)", () => {
  const wf = loadConfig<{ web: { wallet_feed: { kinds: number[]; limit: number; cache_s: number } } }>("limits").web.wallet_feed;
  it("serves /w/<address>/feed.xml as RSS ahead of the page fallback; the page itself stays HTML", async () => {
    const app = await server({ og: { publicUrl: "https://example.test", text: ogText() }, walletFeed: { limits: wf } });
    const r = await app.inject(`/w/${WALLET}/feed.xml`);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toContain("application/rss+xml");
    expect(r.headers["x-robots-tag"]).toBe("noindex");
    expect((await app.inject(`/w/0x12/feed.json`)).statusCode).toBe(400);
    expect((await app.inject(`/w/${WALLET}`)).headers["content-type"]).toContain("text/html");
  });
});
