// Base App / Farcaster mini app (J2g, ADR 0057): the manifest and the embed tags pass the official schemas of
// @farcaster/miniapp-core, the embed sits on the home, token and wallet pages only, and with flags.miniapp off nothing is served.
import { domainMiniAppConfigSchema, miniAppEmbedNextSchema } from "@farcaster/miniapp-core";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadConfig, loadMessages } from "../../src/config.js";
import { openDb } from "../../src/engine/db.js";
import type { TrustConfig } from "../../src/web/client.js";
import { miniappDeps, miniappEmbed, miniappManifest, miniappTags, withMiniappFrames, type MiniappText } from "../../src/web/miniapp.js";
import { ogText } from "../../src/web/og-text.js";
import { buildServer } from "../../src/web/server.js";

const limits = loadConfig<{ trust: TrustConfig; web: { public_url: string; sampleWallet: string; og: { max_kb: number } } }>("limits");
const URL_ = limits.web.public_url;
const deps = miniappDeps(URL_);
const pub = new URL("../../../web/public/", import.meta.url);
const ihdr = (png: Buffer) => ({ sig: png.subarray(1, 4).toString("latin1"), width: png.readUInt32BE(16), height: png.readUInt32BE(20), colourType: png.readUInt8(25) });
const embedOf = (html: string, name: string) => {
  const m = new RegExp(`<meta name="${name}" content="([^"]*)">`).exec(html);
  return m ? (JSON.parse((m[1] ?? "").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")) as Record<string, unknown>) : null;
};

const dist = mkdtempSync(join(tmpdir(), "pegang-miniapp-"));
writeFileSync(join(dist, "index.html"), "<!doctype html><html><head><title>t</title></head><body></body></html>");
copyFileSync(new URL("favicon.ico", pub), join(dist, "favicon.ico"));
afterAll(() => rmSync(dist, { recursive: true, force: true }));

const server = (on: boolean) =>
  buildServer({
    db: openDb(":memory:"),
    lookup: async () => ({ status: "limited", retryAfterS: 1 }),
    trust: limits.trust,
    flags: { us_block_mint: true, mint_ui: false, miniapp: on },
    feedLimit: 10,
    explorer: "https://example.invalid",
    webDist: dist,
    og: { publicUrl: URL_, text: ogText() },
    miniapp: deps,
  });

describe("mini app manifest", () => {
  it("passes the official mini app schema, with absolute https URLs on the public origin", () => {
    const m = miniappManifest(deps);
    const parsed = domainMiniAppConfigSchema.safeParse(m);
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    for (const k of ["iconUrl", "homeUrl", "imageUrl", "splashImageUrl", "heroImageUrl", "ogImageUrl"]) expect(String(m[k])).toMatch(new RegExp(`^${URL_}/`));
    expect(m.canonicalDomain).toBe(new URL(URL_).hostname);
    expect(m).not.toHaveProperty("accountAssociation");
  });

  it("leaves webhookUrl out until a webhook path is configured", () => {
    expect(miniappManifest({ ...deps, config: { ...deps.config, webhook_path: null } })).not.toHaveProperty("webhookUrl");
    expect(miniappManifest({ ...deps, config: { ...deps.config, webhook_path: "/miniapp/webhook" } }).webhookUrl).toBe(`${URL_}/miniapp/webhook`);
  });

  it("goes red when a required field is missing or too long (the schema check is not empty)", () => {
    const noName: Record<string, unknown> = { ...miniappManifest(deps) };
    delete noName.name;
    expect(domainMiniAppConfigSchema.safeParse(noName).success).toBe(false);
    expect(domainMiniAppConfigSchema.safeParse({ ...miniappManifest(deps), name: "P".repeat(33) }).success).toBe(false);
    expect(domainMiniAppConfigSchema.safeParse({ ...miniappManifest(deps), iconUrl: "http://example.com/i.png" }).success).toBe(false);
  });

  it("has text that fits the specification in both language files", () => {
    for (const lang of ["en", "ms"] as const) {
      const text = (loadMessages(lang) as { miniapp: MiniappText }).miniapp;
      const parsed = domainMiniAppConfigSchema.safeParse(miniappManifest({ ...deps, text }));
      expect(parsed.success, `${lang}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
    }
  });

  it("ships an opaque 1024 px icon and 200 px splash image", () => {
    const icon = ihdr(readFileSync(new URL(`.${deps.config.icon_path}`, pub)));
    expect(icon).toEqual({ sig: "PNG", width: deps.config.sizes.icon, height: deps.config.sizes.icon, colourType: 2 });
    const splash = ihdr(readFileSync(new URL(`.${deps.config.splash_path}`, pub)));
    expect(splash).toEqual({ sig: "PNG", width: deps.config.sizes.splash, height: deps.config.sizes.splash, colourType: 2 });
  });
});

describe("mini app embed tags", () => {
  const sample = limits.web.sampleWallet;
  it("sit on the home, token and wallet pages, pass the embed schema and launch the same page", () => {
    for (const path of ["/", "/t/NVDAc", `/w/${sample}`]) {
      const tags = miniappTags(deps, `${path}?lang=ms`);
      const embed = embedOf(tags, "fc:miniapp");
      expect(embed, path).not.toBeNull();
      const parsed = miniAppEmbedNextSchema.safeParse(embed);
      expect(parsed.success, `${path}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
      const action = (embed?.button as { action: { type: string; url: string } }).action;
      expect(action).toMatchObject({ type: "launch_miniapp", url: `${URL_}${path}` });
      expect((embedOf(tags, "fc:frame")?.button as { action: { type: string } }).action.type).toBe("launch_frame");
    }
  });

  it("are absent on other pages, and an odd path launches the home page", () => {
    for (const path of ["/tokens", "/feed", "/t/", "/about"]) expect(miniappTags(deps, path), path).toBe("");
    const odd = miniappEmbed(deps, "/t/<script>");
    expect((odd.button as { action: { url: string } }).action.url).toBe(`${URL_}/`);
  });

  it("use a 3:2 image", () => {
    expect(deps.config.embed.width / deps.config.embed.height).toBeCloseTo(1.5, 5);
  });
});

describe("mini app on the server", () => {
  it("flag on: manifest, 3:2 card, embed tag in HTML and /api/meta say so", async () => {
    const app = await server(true);
    const man = await app.inject({ method: "GET", url: deps.config.manifest_path });
    expect(man.statusCode).toBe(200);
    expect(man.headers["content-type"]).toContain("application/json");
    expect(domainMiniAppConfigSchema.safeParse((man.json() as { miniapp: unknown }).miniapp).success).toBe(true);
    const card = await app.inject({ method: "GET", url: deps.config.embed.image_path });
    expect(card.statusCode).toBe(200);
    expect(ihdr(card.rawPayload)).toMatchObject({ sig: "PNG", width: deps.config.embed.width, height: deps.config.embed.height });
    expect(card.rawPayload.length).toBeLessThanOrEqual(limits.web.og.max_kb * 1024);
    const home = await app.inject({ method: "GET", url: "/" });
    expect(embedOf(home.body, "fc:miniapp")).not.toBeNull();
    expect(embedOf((await app.inject({ method: "GET", url: "/t/NVDAc" })).body, "fc:miniapp")).not.toBeNull();
    expect((await app.inject({ method: "GET", url: "/api/meta" })).json()).toMatchObject({ miniapp: true });
    await app.close();
  }, 30_000);

  it("flag off: manifest 404, no card route, no embed tag, /api/meta miniapp false", async () => {
    const app = await server(false);
    expect((await app.inject({ method: "GET", url: deps.config.manifest_path })).statusCode).toBe(404);
    const card = await app.inject({ method: "GET", url: deps.config.embed.image_path });
    expect(card.headers["content-type"]).not.toContain("image/png");
    const home = await app.inject({ method: "GET", url: "/" });
    expect(home.body).not.toContain("fc:miniapp");
    expect(home.body).not.toContain("fc:frame");
    expect((await app.inject({ method: "GET", url: "/api/meta" })).json()).toMatchObject({ miniapp: false });
    await app.close();
  });

  it("opens frame-ancestors only to the configured clients", () => {
    const csp = withMiniappFrames({ "default-src": ["'self'"], "frame-ancestors": ["'none'"] }, deps.config.frame_ancestors);
    expect(csp["frame-ancestors"]).toEqual(["'self'", ...deps.config.frame_ancestors]);
    expect(csp["default-src"]).toEqual(["'self'"]);
    for (const a of deps.config.frame_ancestors) expect(a).toMatch(/^https:\/\//);
  });
});
