// Pass views, routes, share card and Open Graph tags against a fake contract reader (offline).
import { readFileSync } from "node:fs";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import type { Hex } from "../../src/engine/types.js";
import { cardTree, renderCard } from "../../src/pass/card.js";
import { memo, type HolderRead, type PassReader } from "../../src/pass/chain.js";
import { registerPassRoutes, type PassDeps, type PassLimits } from "../../src/pass/routes.js";
import { cardText } from "../../src/pass/setup.js";
import { builderSuffix, chainStats, eligibility, passView } from "../../src/pass/view.js";
import { ogTags, withOg } from "../../src/web/og.js";

const A = "0x00000000000000000000000000000000000000a1" as Hex;
const INTERNAL = "0x00000000000000000000000000000000000000f1" as Hex;
const T = ["0xb2000000000000000000000000000000000000a1", "0xb2000000000000000000000000000000000000a2", "0xb2000000000000000000000000000000000000a3"] as Hex[];
const candidates = T.map((address, i) => ({ address, symbol: ["NVDAc", "AAPLc", "TSLAc"][i] as string }));
const limits = loadConfig<{ pass: PassLimits }>("limits").pass;

function fakeReader(holders: Record<string, HolderRead>): PassReader {
  const none: HolderRead = { block: 100n, id: 0n, since: 0n, clubs: [], receipts: 0n };
  return {
    contracts: { chainId: 31337, agent: "0x00000000000000000000000000000000000000c1", pass: "0x00000000000000000000000000000000000000c2", rpc: "http://127.0.0.1:1" },
    holder: async (a) => holders[a.toLowerCase()] ?? none,
    ownerOf: async (id) => (Object.entries(holders).find(([, h]) => h.id === id)?.[0] as Hex | undefined) ?? null,
    totals: async () => ({ block: 100n, passes: 2n, minted: 3n, notices: 4n, clubSizes: [2n, 1n, 0n] }),
    balances: async () => ({ block: 100n, balances: [5n, 0n, 7n], listed: [true, true, false] }),
  };
}
const holders = {
  [A]: { block: 100n, id: 2n, since: 1_763_000_000n, clubs: [T[0], T[1]] as Hex[], receipts: 1n },
  [INTERNAL]: { block: 100n, id: 1n, since: 1_762_000_000n, clubs: [T[0]] as Hex[], receipts: 0n },
};
const deps = (reader: PassReader | null, allowed = true): PassDeps => ({
  reader,
  candidates: () => candidates,
  dividendEvents: (token, since) => (token === T[0] && since <= 1_763_000_000 ? 2 : 0),
  internal: [INTERNAL],
  builderCode: "bc_odn9ipy6",
  limits,
  publicUrl: "https://example.test",
  cardText: { en: cardText("en"), ms: cardText("ms") },
  mintAllowed: () => allowed,
});
async function app(d: PassDeps) {
  const a = Fastify();
  registerPassRoutes(a, d);
  return a;
}

describe("pass views", () => {
  it("builds the public view with clubs, receipts and dividend events, and no amounts", async () => {
    const v = await passView(fakeReader(holders), { [T[0] as string]: "NVDAc", [T[1] as string]: "AAPLc" }, deps(null).dividendEvents, A);
    expect(v).toEqual({ address: A, id: "2", since: 1_763_000_000, block: "100", clubs: [candidates[0], candidates[1]], receipts: 1, dividendEvents: 2 });
    expect(await passView(fakeReader(holders), {}, () => 0, "0x00000000000000000000000000000000000000b9")).toBeNull();
  });

  it("offers only listed tokens with a balance above zero", async () => {
    const e = await eligibility(fakeReader({}), candidates, A, 32);
    expect(e).toEqual({ block: "100", passId: null, tokens: [candidates[0]] });
    expect((await eligibility(fakeReader(holders), candidates, A, 32)).passId).toBe("2");
  });

  it("takes internal wallets out of every chain count", async () => {
    const s = await chainStats(fakeReader(holders), candidates, [INTERNAL]);
    expect(s).toMatchObject({ passes: 1, internalPasses: 1, noticesOnchain: 4, clubs: [{ symbol: "NVDAc", size: 1 }, { symbol: "AAPLc", size: 1 }] });
  });

  it("encodes the builder code as an ERC-8021 data suffix", () => {
    const s = builderSuffix("bc_odn9ipy6");
    expect(s.startsWith("0x" + Buffer.from("bc_odn9ipy6").toString("hex"))).toBe(true);
    expect(s.endsWith("80218021802180218021802180218021")).toBe(true);
  });
});

describe("pass routes", () => {
  it("answer not live when no contracts are configured", async () => {
    const a = await app(deps(null));
    expect((await a.inject("/api/pass/config")).json()).toEqual({ live: false });
    expect((await a.inject("/v1/stats")).json()).toEqual({ live: false });
    expect((await a.inject(`/api/p/${A}`)).statusCode).toBe(404);
    expect((await a.inject(`/card/p/${A}.png`)).statusCode).toBe(404);
  });

  it("serve config with the suffix, the pass view, metadata and stats", async () => {
    const a = await app(deps(fakeReader(holders), false));
    const c = (await a.inject("/api/pass/config")).json();
    expect(c).toMatchObject({ live: true, chainId: 31337, mintAllowed: false, maxTokens: limits.max_tokens });
    expect(c.dataSuffix).toBe(builderSuffix("bc_odn9ipy6"));
    expect((await a.inject(`/api/p/${A}`)).json().pass.id).toBe("2");
    expect((await a.inject("/api/p/0x12")).statusCode).toBe(400);
    const meta = (await a.inject("/api/pass/2.json")).json();
    expect(meta).toMatchObject({ name: "Pegang Holder Pass #2", image: `https://example.test/card/p/${A}.png`, external_url: `https://example.test/p/${A}` });
    expect((await a.inject("/api/pass/9.json")).statusCode).toBe(404);
    expect((await a.inject("/v1/stats")).json()).toMatchObject({ live: true, passes: 1, internal: [INTERNAL] });
  });

  it("render a 1200 x 675 PNG card under 300 KB", async () => {
    const a = await app(deps(fakeReader(holders)));
    const r = await a.inject(`/card/p/${A}.png`);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe("image/png");
    const png = r.rawPayload;
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([limits.card_width, limits.card_height]);
    expect(png.length).toBeLessThan(300_000);
  }, 30_000);
});

describe("share card content", () => {
  const v = { address: A, id: "7", since: 1_763_000_000, block: "123", receipts: 0, dividendEvents: 3, clubs: Array.from({ length: 8 }, (_, i) => ({ address: A, symbol: `S${i}c` })) };
  const texts = (n: unknown): string[] =>
    typeof n === "string" ? [n] : Array.isArray(n) ? n.flatMap(texts) : n && typeof n === "object" ? texts((n as { props?: { children?: unknown } }).props?.children) : [];
  const tree = cardTree(v, cardText("en"), limits.card_palette, { width: 1200, height: 675 }, limits.card_symbols_max, "13 Nov 2025");

  it("shows at most the configured symbols then +n, the pass number, date, events, block and disclaimer", () => {
    const t = texts(tree);
    expect(t.filter((x) => /^S\dc$/.test(x))).toHaveLength(limits.card_symbols_max);
    expect(t).toContain(`+${8 - limits.card_symbols_max}`);
    expect(t).toEqual(expect.arrayContaining(["Holder Pass #7", "Pass since 13 Nov 2025", "Dividend events held: 3", "Verified onchain on Base · block 123", cardText("en").disclaimer]));
  });

  it("carries no image other than the drawn guilloche (no logos)", () => {
    const imgs: string[] = [];
    const walk = (n: unknown): void => {
      if (Array.isArray(n)) return n.forEach(walk);
      if (!n || typeof n !== "object") return;
      const node = n as { type: string; props: { src?: string; children?: unknown } };
      if (node.type === "img") imgs.push(node.props.src ?? "");
      walk(node.props.children);
    };
    walk(tree);
    expect(imgs).toHaveLength(1);
    expect(imgs[0]?.startsWith("data:image/svg+xml;base64,")).toBe(true);
  });

  it("renders the BM card too", async () => {
    const png = await renderCard(v, cardText("ms"), limits.card_palette, { width: 1200, height: 675 }, 6, "13 Nov 2025");
    expect(png.length).toBeGreaterThan(1000);
  }, 30_000);

  it("uses the web design tokens for its colours", () => {
    const css = readFileSync(new URL("../../../web/src/styles/tokens.css", import.meta.url), "utf8");
    const token = (name: string) => new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`).exec(css)?.[1];
    expect(limits.card_palette).toEqual({ paper: token("paper"), ink: token("ink"), muted: token("ink-soft"), accent: token("green"), rule: token("rule") });
  });
});

describe("open graph tags", () => {
  const text = { passTitle: "Holder Pass on Pegang", tokenTitle: "{symbol} on Pegang", description: "d", siteName: "S", siteTitle: "Site", siteImageAlt: "alt" };
  const site = { image_path: "/og/site.png", width: 1200, height: 630 };
  it("point /p/<address> at the card and title /t/<symbol>", () => {
    const p = ogTags(`/p/${A.toUpperCase().replace("0X", "0x")}?lang=ms`, "https://x.test", text, site);
    expect(p).toContain(`property="og:image" content="https://x.test/card/p/${A}.png"`);
    expect(p).toContain('name="twitter:card" content="summary_large_image"');
    expect(ogTags("/t/NVDAc", "https://x.test", text, site)).toContain('content="NVDAc on Pegang"');
    expect(ogTags("/p/nope", "https://x.test", text, site)).toContain('property="og:title" content="Site"');
    expect(ogTags("/t/<script>", "https://x.test", text, site)).toContain('property="og:url" content="https://x.test/"');
    expect(withOg("<head></head>", "<meta>")).toBe("<head><meta></head>");
  });
});

describe("memo", () => {
  it("keeps results for the time limit but never keeps rejected values or failures", async () => {
    let now = 0;
    let calls = 0;
    const m = memo<number>(60, 10, () => now, (v) => v !== 0);
    const load = (v: number) => () => (calls++, Promise.resolve(v));
    await m("a", load(1));
    await m("a", load(1));
    expect(calls).toBe(1);
    now = 61_000;
    await m("a", load(1));
    expect(calls).toBe(2);
    await m("b", load(0));
    await Promise.resolve();
    await m("b", load(0));
    expect(calls).toBe(4);
    await m("c", () => Promise.reject(new Error("x"))).catch(() => undefined);
    await m("c", load(2));
    expect(calls).toBe(5);
    expect(await m("c", load(3), true)).toBe(3);
    expect(await m("c", load(4))).toBe(3);
    expect(calls).toBe(6);
  });
});
