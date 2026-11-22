// No-chain preview card (PRD 3.3): example symbols from config, no address, no pass number, no proof line; served only
// while no contracts are configured.
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { previewTree, renderPreview } from "../../src/pass/card.js";
import { registerPassRoutes, type PassDeps, type PassLimits } from "../../src/pass/routes.js";
import { cardText } from "../../src/pass/setup.js";
import type { PassReader } from "../../src/pass/chain.js";

const limits = loadConfig<{ pass: PassLimits }>("limits").pass;
const size = { width: limits.card_width, height: limits.card_height };
const texts = (n: unknown): string[] =>
  typeof n === "string" ? [n] : Array.isArray(n) ? n.flatMap(texts) : n && typeof n === "object" ? texts((n as { props?: { children?: unknown } }).props?.children) : [];

const deps = (reader: PassReader | null): PassDeps => ({
  reader,
  candidates: () => [],
  dividendEvents: () => 0,
  internal: [],
  builderCode: "bc_test",
  limits,
  publicUrl: "https://example.test",
  cardText: { en: cardText("en"), ms: cardText("ms") },
  mintAllowed: () => true,
});

describe("preview card content", () => {
  for (const lang of ["en", "ms"] as const) {
    it(`carries the ${lang} preview notice and example symbols, and no proof line, address or pass number`, () => {
      const text = cardText(lang);
      const t = texts(previewTree(text, ["S1c", "S2c"], limits.card_palette, size, limits.card_symbols_max));
      expect(t).toEqual(expect.arrayContaining(["S1c", "S2c", text.preview.title, text.preview.mark, text.preview.corner, text.disclaimer]));
      const onchainStem = text.onchain.split("{block}")[0] as string;
      expect(t.some((x) => x.includes(onchainStem))).toBe(false);
      expect(t.some((x) => /0x[0-9a-fA-F]{4}/.test(x))).toBe(false);
      expect(t.some((x) => /#\d/.test(x))).toBe(false);
    });
  }

  it("draws the frame in the rule colour, not the accent the issued card uses", () => {
    const root = previewTree(cardText("en"), ["S1c"], limits.card_palette, size, limits.card_symbols_max) as unknown as { props: { style: { border: string } } };
    expect(root.props.style.border).toContain(limits.card_palette.rule);
    expect(root.props.style.border).not.toContain(limits.card_palette.accent);
  });
});

describe("preview card route", () => {
  it("serves a PNG of the configured size while no contracts are configured, in both languages", async () => {
    const a = Fastify();
    registerPassRoutes(a, deps(null));
    for (const q of ["", "?lang=ms"]) {
      const r = await a.inject(`/card/preview.png${q}`);
      expect(r.statusCode).toBe(200);
      expect(r.headers["content-type"]).toBe("image/png");
      const png = r.rawPayload;
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size.width, size.height]);
      expect(png.length).toBeLessThan(300_000);
    }
  }, 30_000);

  it("is gone once contracts are configured", async () => {
    const a = Fastify();
    registerPassRoutes(a, deps({} as PassReader));
    expect((await a.inject("/card/preview.png")).statusCode).toBe(404);
  });

  it("renders a PNG directly from the config symbols", async () => {
    const png = await renderPreview(cardText("en"), limits.preview_symbols, limits.card_palette, size, limits.card_symbols_max);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
  }, 30_000);
});
