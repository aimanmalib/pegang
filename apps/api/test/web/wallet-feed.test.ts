// Per wallet feeds (J2l): a wallet sees notices only for tokens it holds (Base) or follows (Base Sepolia); invalid
// addresses get 400; the RSS document is well formed. Fixture tokens and wallets are frozen shapes, not live data.
import Fastify from "fastify";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { describe, expect, it } from "vitest";
import { insertNotice } from "../../src/agent/store.js";
import type { NoticeKind } from "../../src/agent/detect.js";
import type { Hex } from "../../src/engine/types.js";
import type { LookupResult } from "../../src/wallet/lookup.js";
import { registerWalletFeed } from "../../src/web/wallet-feed.js";
import type { NoticeText } from "../../src/web/notices.js";
import { openIndexDb, SepoliaIndex } from "../../src/sepolia/index-store.js";
import { freshDb } from "../agent/fixture.js";

const NVDA: Hex = "0x00000000000000000000000000000000000000a1";
const AAPL: Hex = "0x00000000000000000000000000000000000000b2";
const TSLA: Hex = "0x00000000000000000000000000000000000000c3";
const HOLDER = "0x1111111111111111111111111111111111111111";
const TEXT: NoticeText = {
  feedTitle: "Feed",
  feedDescription: "All",
  item: "{symbol}: {kind}",
  kinds: { "1": "minted", "3": "multiplier changed", "5": "paused <changed>" },
  walletFeedTitle: "Notices for {wallet}",
  walletFeedDescription: "Held & followed",
  block: "Block",
};
const LIMITS = { kinds: [2, 3, 4, 5], limit: 10, cache_s: 300 };

type Held = LookupResult<{ tokens: { token: string }[] }>;

function setup(opts: { held?: Hex[]; result?: Held; followed?: (w: string) => string[] } = {}) {
  const db = freshDb();
  let n = 0;
  const add = (token: Hex, symbol: string, kind: NoticeKind) =>
    insertNotice(db, { kind, token, symbol, ref: String(++n), before: "1", after: "2", block: String(100 + n), timestamp: n, source: "chain" }, "offchain", `2026-12-0${n}T00:00:00Z`);
  add(NVDA, "NVDAc", 3);
  add(AAPL, "AAPLc", 3);
  add(TSLA, "TSLAc", 5);
  add(NVDA, "NVDAc", 1); // kind outside limits.kinds: never listed
  const asked: Hex[] = [];
  const a = Fastify();
  registerWalletFeed(a, {
    db,
    publicUrl: "https://example.test",
    explorer: "https://scan.test",
    text: TEXT,
    limits: LIMITS,
    held: async (_ip, w) => {
      asked.push(w);
      return opts.result ?? { status: "ok", cached: false, value: { tokens: (opts.held ?? []).map((token) => ({ token })) } };
    },
    followed: opts.followed,
    ip: () => "203.0.113.9",
  });
  return { a, asked };
}

type Feed = { version: string; title: string; feed_url: string; items: { title: string; _pegang: { symbol: string; kind: number } }[] };

describe("per wallet feed", () => {
  it("a wallet holding NVDAc receives NVDAc notices only, of the configured kinds", async () => {
    const { a, asked } = setup({ held: [NVDA] });
    const r = await a.inject(`/w/${HOLDER}/feed.json`);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toContain("application/feed+json");
    expect(r.headers["x-robots-tag"]).toBe("noindex");
    expect(r.headers["cache-control"]).toBe(`public, max-age=${LIMITS.cache_s}`);
    const f = r.json() as Feed;
    expect(f.version).toBe("https://jsonfeed.org/version/1.1");
    expect(f.items.map((i) => i._pegang.symbol)).toEqual(["NVDAc"]);
    expect(f.items.every((i) => LIMITS.kinds.includes(i._pegang.kind))).toBe(true);
    expect(f.title).toBe("Notices for 0x1111…1111");
    expect(f.feed_url).toBe(`https://example.test/w/${HOLDER}/feed.json`);
    expect(asked).toHaveLength(1);
  });

  it("followed Base Sepolia tokens join held ones; a wallet with neither gets an empty feed", async () => {
    const { a } = setup({ held: [NVDA], followed: (w) => (w.toLowerCase() === HOLDER ? [TSLA] : []) });
    const f = (await a.inject(`/w/${HOLDER}/feed.json`)).json() as Feed;
    expect(f.items.map((i) => i._pegang.symbol).sort()).toEqual(["NVDAc", "TSLAc"]);
    const empty = setup({ held: [] });
    expect(((await empty.a.inject(`/w/${HOLDER}/feed.json`)).json() as Feed).items).toEqual([]);
  });

  it("invalid address = 400 without a chain read; limited = 429 and unavailable = 503 with Retry-After", async () => {
    const { a, asked } = setup({ held: [NVDA] });
    for (const bad of ["0x123", "nvda", `${HOLDER}00`]) {
      expect((await a.inject(`/w/${bad}/feed.xml`)).statusCode).toBe(400);
      expect((await a.inject(`/w/${bad}/feed.json`)).statusCode).toBe(400);
    }
    expect(asked).toHaveLength(0);
    const lim = await setup({ result: { status: "limited", retryAfterS: 12 } }).a.inject(`/w/${HOLDER}/feed.xml`);
    expect(lim.statusCode).toBe(429);
    expect(lim.headers["retry-after"]).toBe("12");
    expect((await setup({ result: { status: "unavailable", retryAfterS: 30 } }).a.inject(`/w/${HOLDER}/feed.json`)).statusCode).toBe(503);
  });

  it("RSS is well formed XML with one item per notice and escaped text", async () => {
    const { a } = setup({ held: [NVDA, TSLA] });
    const r = await a.inject(`/w/${HOLDER}/feed.xml`);
    expect(r.headers["content-type"]).toContain("application/rss+xml");
    expect(XMLValidator.validate(r.body)).toBe(true);
    expect(r.body).toContain("paused &lt;changed&gt;");
    const doc = new XMLParser().parse(r.body) as { rss: { channel: { title: string; description: string; item: { title: string; guid: string; pubDate: string; description: string }[] } } };
    const ch = doc.rss.channel;
    expect(ch.title).toBe("Notices for 0x1111…1111");
    expect(ch.description).toBe("Held & followed");
    expect(ch.item.map((i) => i.title)).toEqual(["TSLAc: paused <changed>", "NVDAc: multiplier changed"]);
    expect(ch.item.every((i) => /^https:\/\/example\.test\/n\/\d+\.json$/.test(i.guid) && !Number.isNaN(Date.parse(i.pubDate)))).toBe(true);
    // Each item names the Base block its notice was read at (J2n: an RSS reader shows where to check it on chain).
    expect(ch.item.map((i) => i.description.split(" · ")[0])).toEqual(["Block 103", "Block 101"]);
  });

  it("Sepolia index: the latest follow or unfollow per token decides what a wallet follows", () => {
    const idx = new SepoliaIndex(openIndexDb(":memory:"), "agent:pass", []);
    const ev = (block: bigint, kind: "follow" | "unfollow", token: string, wallet = HOLDER) => ({ block, logIndex: 0, kind, wallet, token, uri: null, hash: null });
    idx.addPage([ev(1n, "follow", NVDA), ev(2n, "follow", TSLA), ev(3n, "unfollow", TSLA), ev(4n, "follow", AAPL, "0x2222222222222222222222222222222222222222")], 4n);
    expect(idx.followedTokens(HOLDER.toUpperCase().replace("0X", "0x"))).toEqual([NVDA]);
  });
});
