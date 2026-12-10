// Public read API (PRD 4.7): every GET route in content/api/openapi.json answers 200 with the documented shape, every /v1
// route the server registers is documented, CORS is open on GET, and the per-IP minute limit holds.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { insertNotice, openNoticeTables } from "../../src/agent/store.js";
import { loadConfig, loadMessages } from "../../src/config.js";
import { openDb, saveBootstrap, saveReading, upsertTokens } from "../../src/engine/db.js";
import type { Hex } from "../../src/engine/types.js";
import { contentDir, openApi, skillMd } from "../../src/v1/docs.js";
import { v1Deps } from "../../src/v1/setup.js";
import { walletLookup, type LookupLimits } from "../../src/wallet/lookup.js";
import type { TrustConfig } from "../../src/web/client.js";
import { passDeps } from "../../src/pass/setup.js";
import { ogText } from "../../src/web/og-text.js";
import { buildServer } from "../../src/web/server.js";
import { openUsageDb } from "../../src/usage/counter.js";
import { usageFromConfig } from "../../src/usage/setup.js";

const trust = loadConfig<{ trust: TrustConfig }>("limits").trust;
const TOKEN = "0xb20000000000000000000078ee7ce2fe4908108c" as Hex;
const WAD = 10n ** 18n;

function seeded() {
  const db = openDb(":memory:");
  upsertTokens(
    db,
    [{ address: TOKEN, symbol: "NVDAc", name: "Fixture Corp", decimals: 8, first_mint_date: null, api_multiplier: null, nav_price: null, nav_price_updated_at: null, paused_features: null, monitored: 1 }],
    "2026-11-15T00:00:00Z",
  );
  const change = { token: TOKEN, block: 100n, timestamp: 1000, before: WAD, after: WAD + 5n * 10n ** 14n, kind: "distribution" as const, logVerified: true };
  saveBootstrap(db, TOKEN, 50n, 120n, [change]);
  saveReading(db, { token: TOKEN, block: 130n, multiplier: change.after, newUIMultiplier: 2n * WAD, effectiveAt: 5000n }, [], "2026-11-15T00:00:00Z");
  openNoticeTables(db);
  for (const ref of ["a", "b", "c"]) {
    insertNotice(db, { kind: 2, token: TOKEN, symbol: "NVDAc", ref, before: "1", after: "2", block: "100", timestamp: 1000, source: "chain" }, "offchain", "2026-11-15T00:00:00Z");
  }
  return db;
}

const held = { token: TOKEN, raw: "100000000", units: "1.0005", dividendUnits: "0.0005", eventsHeld: 1, distributions: 1, ratioChanges: 0, pending: null, price: null, valueUsd: null, dividendValueUsd: null, historyUnavailable: false };
const dist = mkdtempSync(join(tmpdir(), "pegang-v1-"));
writeFileSync(join(dist, "index.html"), "<!doctype html><head><title>t</title></head>");
afterAll(() => rmSync(dist, { recursive: true, force: true }));

const v1 = v1Deps();
async function server(perMinute = 1000, db = seeded()) {
  const app = await buildServer({
    db,
    lookup: walletLookup({ ...loadConfig<{ lookup: LookupLimits }>("limits").lookup, per_ip_per_minute: 1000, cache_s: 60 }, async (w) => ({ wallet: w, block: "130", tokens: [held], noteKey: "position.notCounted" })),
    trust,
    flags: { us_block_mint: true, mint_ui: false },
    feedLimit: 10,
    explorer: "https://example.invalid",
    webDist: dist,
    nowS: () => 2000,
    og: { publicUrl: "https://pegang.example", text: ogText() },
    pass: (mintAllowed) => passDeps(db, mintAllowed),
    v1: { ...v1, limits: { ...v1.limits, per_ip_per_minute: perMinute } },
    usage: usageFromConfig(openUsageDb(":memory:")),
  });
  return app;
}

type Schema = { $ref?: string; type?: string | string[]; required?: string[]; properties?: Record<string, Schema>; items?: Schema; allOf?: Schema[]; enum?: unknown[] };
const spec = openApi("https://pegang.example", 60) as unknown as { paths: Record<string, Record<string, { parameters?: { name: string; in: string; example: unknown }[]; responses: Record<string, { content?: Record<string, { schema: Schema }> }> }>>; components: { schemas: Record<string, Schema> } };

/** Minimal JSON Schema check: $ref, allOf, type (with null), required, properties, items, enum. Returns the failing paths. */
function check(value: unknown, s: Schema, at = "$"): string[] {
  if (s.$ref) return check(value, spec.components.schemas[s.$ref.split("/").at(-1)!]!, at);
  const errs: string[] = (s.allOf ?? []).flatMap((x) => check(value, x, at));
  const types = s.type === undefined ? [] : Array.isArray(s.type) ? s.type : [s.type];
  const kind = value === null ? "null" : Array.isArray(value) ? "array" : Number.isInteger(value) ? "integer" : typeof value;
  if (types.length && !types.includes(kind) && !(kind === "integer" && types.includes("number"))) return [...errs, `${at}: ${kind} not ${types.join("|")}`];
  if (s.enum && !s.enum.includes(value)) errs.push(`${at}: ${String(value)} not in enum`);
  if (kind === "object") {
    const o = value as Record<string, unknown>;
    for (const k of s.required ?? []) if (!(k in o)) errs.push(`${at}.${k}: missing`);
    for (const [k, p] of Object.entries(s.properties ?? {})) if (k in o) errs.push(...check(o[k], p, `${at}.${k}`));
  }
  if (kind === "array" && s.items) (value as unknown[]).forEach((x, i) => errs.push(...check(x, s.items!, `${at}[${i}]`)));
  return errs;
}

const getPaths = Object.entries(spec.paths).filter(([, ops]) => ops.get);

describe("OpenAPI contract", () => {
  it.each(getPaths)("GET %s answers 200 with the documented shape", async (path, ops) => {
    const op = ops.get!;
    let url = path;
    const query: string[] = [];
    for (const p of op.parameters ?? []) {
      if (p.in === "path") url = url.replace(`{${p.name}}`, String(p.example));
      else query.push(`${p.name}=${String(p.example)}`);
    }
    const app = await server();
    const res = await app.inject({ method: "GET", url: query.length ? `${url}?${query.join("&")}` : url });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe("*");
    expect(check(res.json(), op.responses["200"]!.content!["application/json"]!.schema)).toEqual([]);
  });

  it("documents every /v1 route the server registers", async () => {
    const app = await server();
    await app.ready();
    const listed = app.printRoutes({ commonPrefix: false });
    const documented = new Set(Object.keys(spec.paths).map((p) => p.replace(/\{(\w+)\}/g, ":$1")));
    const v1Routes = [...listed.matchAll(/\s(v1\/\S+) \(/g)].map((m) => `/${m[1]!}`).filter((r) => r !== "/v1/*");
    expect(v1Routes.length).toBeGreaterThanOrEqual(getPaths.length);
    for (const r of v1Routes) expect(documented, r).toContain(r);
  });

  it("documents the receipt route registered by src/receipt", () => {
    expect(spec.paths["/v1/receipt"]?.post).toBeDefined();
  });

  it("documents the question route registered by src/ask", () => {
    expect(spec.paths["/v1/ask"]?.post).toMatchObject({ operationId: "ask", requestBody: { required: true } });
  });
});

describe("/v1 behaviour", () => {
  it("finds a token by address as well as by symbol", async () => {
    const app = await server();
    const a = (await app.inject({ url: `/v1/token/${TOKEN.toUpperCase().replace("0X", "0x")}` })).json() as { symbol: string };
    expect(a.symbol).toBe("NVDAc");
    expect((await app.inject({ url: "/v1/token/nvdac" })).statusCode).toBe(200);
    expect((await app.inject({ url: "/v1/multiplier/ZZZc" })).statusCode).toBe(404);
  });

  it("pages notices with since and next", async () => {
    const app = await server();
    const first = (await app.inject({ url: "/v1/notices?since=0" })).json() as { next: number; notices: { id: number }[] };
    expect(first.notices.map((n) => n.id)).toEqual([1, 2, 3]);
    const rest = (await app.inject({ url: `/v1/notices?since=${first.notices[0]!.id}` })).json() as { next: number; notices: { id: number }[] };
    expect(rest.notices.map((n) => n.id)).toEqual([2, 3]);
    const none = (await app.inject({ url: `/v1/notices?since=${first.next}` })).json() as { next: number; notices: unknown[] };
    expect(none).toMatchObject({ next: first.next, notices: [] });
    expect((await app.inject({ url: "/v1/notices?since=-1" })).statusCode).toBe(400);
  });

  it("limits GET /v1 per client IP per minute and says when to retry", async () => {
    const app = await server(2);
    expect((await app.inject({ url: "/v1/tokens" })).statusCode).toBe(200);
    expect((await app.inject({ url: "/v1/stats" })).statusCode).toBe(200);
    const third = await app.inject({ url: "/v1/tokens" });
    expect(third.statusCode).toBe(429);
    expect(Number(third.headers["retry-after"])).toBeGreaterThan(0);
    expect((await app.inject({ url: "/v1/tokens", remoteAddress: "198.51.100.9" })).statusCode).toBe(200);
  });

  it("/v1/tokens and /v1/token/<symbol> carry priceAsOf, priceStale and priceSource from the pool tick", async () => {
    const app = await server();
    const none = (await app.inject({ url: "/v1/tokens" })).json() as Record<string, unknown>[];
    expect(none[0]).toMatchObject({ priceAsOf: null, priceStale: null, priceSource: null });
    // The server clock is 2000: a tick at 1000 is fresh, one at 2000 - stale limit - 1 is stale.
    const limit = loadConfig<{ engine: { price_stale_after_s: number } }>("limits").engine.price_stale_after_s;
    for (const [ts, stale] of [[1000, false], [2000 - limit - 1, true]] as const) {
      const db = seeded();
      db.prepare("INSERT INTO pool_ticks (address, ts, pool_price, reserve_usd, volume_24h) VALUES (?, ?, 12, 1000, 10)").run(TOKEN, ts);
      db.prepare("INSERT INTO price_status (id, stale, last_ok_at, paused_until) VALUES (1, 0, ?, NULL)").run(ts);
      const one = await server(1000, db);
      const list = (await one.inject({ url: "/v1/tokens" })).json() as Record<string, unknown>[];
      const detail = (await one.inject({ url: "/v1/token/NVDAc" })).json() as Record<string, unknown>;
      for (const t of [list[0]!, detail]) expect(t).toMatchObject({ priceAsOf: new Date(ts * 1000).toISOString(), priceStale: stale, priceSource: "gecko" });
      const st = (await one.inject({ url: "/api/stats" })).json() as { prices: unknown };
      expect(st.prices).toEqual({ total: 1, fresh: stale ? 0 : 1, newestAsOf: new Date(ts * 1000).toISOString(), staleAfterS: limit });
    }
  });

  it("keeps POST /v1/receipt out of open CORS", async () => {
    const app = await server();
    const res = await app.inject({ method: "POST", url: "/v1/receipt", payload: {} });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("usage counts through the server (KP28)", () => {
  const OUT = "203.0.113.9";
  const usage = async (app: Awaited<ReturnType<typeof server>>) =>
    ((await app.inject({ url: "/v1/stats", headers: { "x-pegang-measure": "1" }, remoteAddress: OUT })).json() as { usage: { today: Record<string, number>; method: string } }).usage;

  it("counts program calls, skill fetches and distinct wallets; the site's own calls, measuring and this host are left out", async () => {
    const app = await server();
    await app.inject({ url: "/v1/tokens", remoteAddress: OUT });
    await app.inject({ url: "/v1/tokens", headers: { "x-pegang-client": "web" }, remoteAddress: OUT });
    await app.inject({ url: "/v1/tokens", headers: { "x-pegang-measure": "1" }, remoteAddress: OUT });
    await app.inject({ url: "/v1/tokens" });
    await app.inject({ url: "/skill.md", remoteAddress: OUT });
    const w = "0x1111111111111111111111111111111111111111";
    await app.inject({ url: `/api/w/${w}`, headers: { "x-pegang-client": "web" }, remoteAddress: OUT });
    await app.inject({ url: `/api/w/${w}`, headers: { "x-pegang-client": "web" }, remoteAddress: "198.51.100.4" });
    const u = await usage(app);
    expect(u.today).toEqual({ wallet_lookups: 1, v1_calls_program: 1, skill_fetches: 1, mcp_calls: 0, x402_settled: 0 });
    expect(u.method).toBe((loadMessages("en") as { usage: { method: string } }).usage.method);
    const site = (await app.inject({ url: "/api/stats", remoteAddress: OUT })).json() as { usage: { today: Record<string, number> } | null };
    expect(site.usage?.today.wallet_lookups).toBe(1);
  });
});

describe("API documents", () => {
  it("serves openapi.json with the public server and the configured limit", async () => {
    const app = await server();
    const doc = (await app.inject({ url: "/openapi.json" })).json() as { servers: { url: string }[]; "x-rate-limit": { per_ip_per_minute: number } };
    expect(doc.servers[0]!.url).toBe(loadConfig<{ web: { public_url: string } }>("limits").web.public_url);
    expect(doc["x-rate-limit"].per_ip_per_minute).toBe(loadConfig<{ api: { per_ip_per_minute: number } }>("limits").api.per_ip_per_minute);
  });

  it("serves skill.md with every slot filled, the fixed disclaimer and the builder suffix", async () => {
    const app = await server();
    const res = await app.inject({ url: "/skill.md" });
    expect(res.headers["content-type"]).toContain("text/markdown");
    const en = loadMessages("en") as { disclaimer: { full: string } };
    expect(res.body).toContain(en.disclaimer.full);
    expect(res.body).not.toMatch(/\{\{\w+\}\}/);
    expect(res.body).toMatch(/0x[0-9a-f]{20,}/);
  });

  it("names contract addresses when given and says not deployed otherwise", () => {
    const base = { publicUrl: "u", chainId: 8453, perMinute: 60, builderCode: "bc", builderSuffix: "0x00", disclaimer: "d", notDeployed: "NOT_YET", overLimit: "o" };
    expect(skillMd({ ...base, pass: null, agent: null })).toContain("PegangPass: NOT_YET");
    expect(skillMd({ ...base, pass: "0xpass", agent: "0xagent" })).toContain("PegangPass: 0xpass");
  });

  it("rejects an unknown slot in the template", () => {
    const dir = mkdtempSync(join(tmpdir(), "pegang-skill-"));
    try {
      mkdirSync(join(dir, "api"));
      writeFileSync(join(dir, "api", "skill.md"), "{{nope}}");
      expect(() => skillMd({ publicUrl: "", chainId: 1, perMinute: 1, pass: null, agent: null, builderCode: "", builderSuffix: "", disclaimer: "", notDeployed: "", overLimit: "" }, dir)).toThrow(/nope/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(contentDir()).toMatch(/content$/);
  });

  it("serves the Bankr skill read-only: every route it names is a GET in openapi.json, nothing else", async () => {
    const app = await server();
    const res = await app.inject({ url: "/bankr/SKILL.md" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/markdown");
    expect(res.headers["access-control-allow-origin"]).toBe("*");
    const body = res.body;
    expect(body).not.toMatch(/\{\{\w+\}\}/);
    expect(body).toMatch(/^---\nname: pegang\ndescription: .+\n---\n/);
    const doc = openApi("u", 1);
    const named = [...body.matchAll(/`(GET|POST|PUT|PATCH|DELETE) (\/v1\/[^`?\s]*)/g)];
    expect(named.length).toBeGreaterThan(0);
    for (const [, method, path] of named) {
      expect(method).toBe("GET");
      const spec = path!.replace(/<[^>]+>/g, "{}");
      const match = Object.keys(doc.paths).find((p) => p.replace(/\{[^}]+\}/g, "{}") === spec);
      expect(match, path).toBeDefined();
      expect(doc.paths[match!]!.get, path).toBeDefined();
    }
    // Every GET route of the public API is covered, so the skill does not drift behind openapi.json.
    const gets = Object.entries(doc.paths).filter(([, m]) => m.get).map(([p]) => p.replace(/\{[^}]+\}/g, "{}"));
    const covered = new Set(named.map(([, , p]) => p!.replace(/<[^>]+>/g, "{}")));
    expect([...covered].sort()).toEqual(gets.sort());
    expect(body).not.toMatch(/\/v1\/(receipt|ask)\b|\b(private key|api key:|0x[0-9a-fA-F]{64})/i);
  });
});
