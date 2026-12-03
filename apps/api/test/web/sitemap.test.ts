// /sitemap.xml and /robots.txt (H9): real XML with the fixed pages, tokens, weekly reports and notices; no wallet page;
// robots.txt points at the sitemap; both come from the API server, not the app shell.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { insertNotice, openNoticeTables } from "../../src/agent/store.js";
import { loadConfig } from "../../src/config.js";
import { openDb, upsertTokens } from "../../src/engine/db.js";
import type { Hex } from "../../src/engine/types.js";
import { openWeeklyTable } from "../../src/weekly/store.js";
import { ogText } from "../../src/web/og-text.js";
import { buildServer } from "../../src/web/server.js";
import { sitemapPaths, type SitemapConfig } from "../../src/web/sitemap.js";

const TOKEN = "0xa1000000000000000000000000000000000000aa" as Hex;
const ORIGIN = "https://pegang.test";
const cfg = loadConfig<{ web: { sitemap: SitemapConfig } }>("limits").web.sitemap;

const dist = mkdtempSync(join(tmpdir(), "pegang-sitemap-"));
writeFileSync(join(dist, "index.html"), "<!doctype html><head><title>shell</title></head>");
afterAll(() => rmSync(dist, { recursive: true, force: true }));

function seeded() {
  const db = openDb(":memory:");
  const row = (address: Hex, symbol: string) => ({ address, symbol, name: "Fixture Corp", decimals: 8, first_mint_date: null, api_multiplier: null, nav_price: null, nav_price_updated_at: null, paused_features: null, monitored: 1 as const });
  upsertTokens(db, [row(TOKEN, "NVDAc"), row("0xa1000000000000000000000000000000000000bb", "S&Pc")], "2026-11-15T00:00:00Z");
  openNoticeTables(db);
  for (const ref of ["10", "11", "12"]) insertNotice(db, { kind: 3, token: TOKEN, symbol: "NVDAc", ref, before: "1", after: "2", block: ref, timestamp: 1, source: "chain" }, "offchain", "2026-11-19T21:56:00Z");
  openWeeklyTable(db);
  db.prepare("INSERT INTO weekly_reports VALUES (?, ?, ?, ?)").run("2026-11-30", "{}", "0x00", "2026-11-30T13:00:00Z");
  return db;
}

const server = (sitemap: SitemapConfig | undefined = cfg) =>
  buildServer({
    db: seeded(),
    lookup: async () => ({ status: "limited", retryAfterS: 1 }),
    trust: loadConfig<{ trust: Parameters<typeof buildServer>[0]["trust"] }>("limits").trust,
    flags: { us_block_mint: true, mint_ui: false },
    feedLimit: 10,
    explorer: "https://example.invalid",
    webDist: dist,
    nowS: () => 2000,
    sitemap,
    og: { publicUrl: ORIGIN, text: ogText() },
  });

describe("sitemap", () => {
  it("serves XML with the fixed pages, every token, the weekly reports and the notices, and no wallet page", async () => {
    const app = await server();
    const res = await app.inject("/sitemap.xml");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^application\/xml/);
    expect(res.body.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(res.body).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(res.body).not.toContain("<title>shell</title>");
    const locs = [...res.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    for (const p of cfg.pages) expect(locs).toContain(`${ORIGIN}${p}`);
    for (const p of ["/tokens", "/feed", "/t/NVDAc", "/t/S%26Pc", "/weekly/2026-11-30", "/n/1", "/n/2", "/n/3"]) expect(locs).toContain(`${ORIGIN}${p}`);
    expect(locs.indexOf(`${ORIGIN}/n/3`)).toBeLessThan(locs.indexOf(`${ORIGIN}/n/1`));
    expect(locs.some((l) => l!.includes("/w/"))).toBe(false);
    expect(new Set(locs).size).toBe(locs.length);
  });

  it("never lists a /w/ path even when the config names one, and keeps to max_urls", () => {
    const db = seeded();
    expect(sitemapPaths({ db, pages: ["/", "/w/0x1"], max_urls: 1000 })).not.toContain("/w/0x1");
    expect(sitemapPaths({ db, pages: ["/", "/tokens"], max_urls: 3 })).toEqual(["/", "/tokens", "/t/NVDAc"]);
  });

  it("robots.txt allows all and points at the sitemap", async () => {
    const app = await server();
    const res = await app.inject("/robots.txt");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^text\/plain/);
    expect(res.body).toContain("Allow: /");
    expect(res.body).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  });
});
