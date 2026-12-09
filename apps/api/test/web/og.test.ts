// Site link preview (ADR 0023): every HTML page without its own tags carries the full og/twitter set with absolute https URLs,
// the site card is a 1200 x 630 PNG within the byte budget of limits.json web.og, and the committed icons are real images.
import { readFileSync, mkdtempSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadConfig, loadMessages } from "../../src/config.js";
import { openDb } from "../../src/engine/db.js";
import type { TrustConfig } from "../../src/web/client.js";
import { ogTags } from "../../src/web/og.js";
import { ogText } from "../../src/web/og-text.js";
import { buildServer } from "../../src/web/server.js";
import { renderSiteCard, siteCardDeps, siteCardText, type SiteCardDeps } from "../../src/web/site-card.js";

const limits = loadConfig<{ trust: TrustConfig; web: { public_url: string; og: SiteCardDeps["limits"] & { icon_sizes: { favicon: number; apple_touch: number } } } }>("limits");
const og = limits.web.og;
const URL_ = limits.web.public_url;
const pub = new URL("../../../web/public/", import.meta.url);
const ihdr = (png: Buffer) => ({ sig: png.subarray(1, 4).toString("latin1"), width: png.readUInt32BE(16), height: png.readUInt32BE(20) });
const meta = (html: string, key: string) => new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)">`).exec(html)?.[1];

const dist = mkdtempSync(join(tmpdir(), "pegang-og-"));
writeFileSync(join(dist, "index.html"), "<!doctype html><html><head><title>t</title></head><body></body></html>");
copyFileSync(new URL("favicon.ico", pub), join(dist, "favicon.ico"));
afterAll(() => rmSync(dist, { recursive: true, force: true }));

const server = (site?: SiteCardDeps) =>
  buildServer({
    db: openDb(":memory:"),
    lookup: async () => ({ status: "limited", retryAfterS: 1 }),
    trust: limits.trust,
    flags: { us_block_mint: true, mint_ui: false },
    feedLimit: 10,
    explorer: "https://example.invalid",
    webDist: dist,
    og: { publicUrl: URL_, text: ogText(), ...(site ? { site } : {}) },
  });

describe("site link preview tags", () => {
  it("give every page without its own tags the full set with absolute https URLs", () => {
    const text = ogText();
    for (const path of ["/", "/tokens", "/feed?x=1", "/about"]) {
      const t = ogTags(path, URL_, text, og);
      expect(meta(t, "og:title")).toBe(text.siteTitle);
      expect(meta(t, "og:description")).toBe(text.description);
      expect(t).toContain(`<meta name="description" content="${text.description}">`);
      expect(meta(t, "og:image")).toBe(`${URL_}${og.image_path}`);
      expect(meta(t, "og:image:width")).toBe(String(og.width));
      expect(meta(t, "og:image:height")).toBe(String(og.height));
      expect(meta(t, "og:image:alt")).toBe(text.siteImageAlt);
      expect(meta(t, "og:url")).toBe(`${URL_}${path.split("?")[0]}`);
      expect(meta(t, "og:site_name")).toBe(text.siteName);
      expect(meta(t, "og:type")).toBe("website");
      expect(meta(t, "twitter:card")).toBe("summary_large_image");
      expect(meta(t, "og:image")).toMatch(/^https:\/\//);
    }
  });

  it("use the existing public home title and keep odd paths out of og:url", () => {
    for (const lang of ["en", "ms"] as const) {
      const m = loadMessages(lang) as { home: { title: string }; og: { siteTitle: string } };
      expect(m.og.siteTitle).toBe(m.home.title);
    }
    expect(meta(ogTags("/%E0%A4%A", URL_, ogText(), og), "og:url")).toBe(`${URL_}/`);
    expect(meta(ogTags('/a"><script>', URL_, ogText(), og), "og:url")).toBe(`${URL_}/`);
    expect(meta(ogTags("/t/NVDAc", URL_, ogText(), og), "og:image")).toBe(`${URL_}${og.image_path}`);
  });

  it("are served in the head of / and of client routes", async () => {
    const app = await server();
    for (const path of ["/", "/tokens"]) {
      const r = await app.inject(path);
      expect(r.statusCode).toBe(200);
      expect(r.headers["content-type"]).toContain("text/html");
      const head = r.body.slice(0, r.body.indexOf("</head>"));
      expect(meta(head, "og:image")).toBe(`${URL_}${og.image_path}`);
      expect(meta(head, "twitter:card")).toBe("summary_large_image");
      expect(head).toMatch(/<meta name="description" content="[^"]+">/);
    }
  });
});

describe("site card", () => {
  it("is a 1200 x 630 PNG within the byte budget in both languages, cached", async () => {
    const app = await server();
    for (const q of ["", "?lang=ms"]) {
      const r = await app.inject(`${og.image_path}${q}`);
      expect(r.statusCode).toBe(200);
      expect(r.headers["content-type"]).toBe("image/png");
      expect(r.headers["cache-control"]).toBe(`public, max-age=${og.cache_s}`);
      const png = r.rawPayload;
      expect(ihdr(png)).toEqual({ sig: "PNG", width: og.width, height: og.height });
      expect(png.length).toBeLessThanOrEqual(og.max_kb * 1024);
      expect((await app.inject(`${og.image_path}${q}`)).rawPayload.equals(png)).toBe(true);
    }
  }, 30_000);

  it("would fail the byte check under a 1 KB budget (the size check measures real bytes)", async () => {
    const d = siteCardDeps(URL_);
    const png = await renderSiteCard(siteCardText("en"), d.host, d.palette, { width: og.width, height: og.height });
    expect(png.length).toBeGreaterThan(1024);
  }, 30_000);
});

describe("site icons", () => {
  it("are a seal SVG in the card palette, a 32 px PNG in an ICO container and a 180 px apple touch icon", () => {
    const pal = loadConfig<{ pass: { card_palette: Record<string, string> } }>("limits").pass.card_palette;
    const svg = readFileSync(new URL("icon.svg", pub), "utf8");
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    expect(svg).toContain(pal.accent);
    expect(svg).toContain(pal.paper);
    expect(svg).not.toMatch(/<text|vite|react/i);
    const ico = readFileSync(new URL("favicon.ico", pub));
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 1]);
    expect(ico.readUInt32LE(18)).toBe(22);
    expect(ihdr(ico.subarray(22))).toEqual({ sig: "PNG", width: og.icon_sizes.favicon, height: og.icon_sizes.favicon });
    const apple = readFileSync(new URL("apple-touch-icon.png", pub));
    expect(ihdr(apple)).toEqual({ sig: "PNG", width: og.icon_sizes.apple_touch, height: og.icon_sizes.apple_touch });
  });

  it("are linked from the page head and /favicon.ico is served as an image, not the app page", async () => {
    const html = readFileSync(new URL("../../../web/index.html", import.meta.url), "utf8");
    expect(html).toContain('<link rel="icon" href="/icon.svg" type="image/svg+xml" />');
    expect(html).toContain('<link rel="icon" href="/favicon.ico" sizes="32x32" />');
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />');
    const r = await (await server()).inject("/favicon.ico");
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toMatch(/^image\//);
  });
});
