// Public read-only MCP server (KP29, ADR 0042): tools/list names exactly the four tools, every tool answers what its /v1 route
// answers, no tool writes, the /v1 minute limit and the Tanya Pegang day limit apply to the caller's IP, and usage counts one
// mcp_calls per answered tools/call (none for tools/list, measuring or errors) without counting the inner /v1 call again.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { insertNotice, openNoticeTables } from "../../src/agent/store.js";
import { answerDeps, askConfig } from "../../src/ask/setup.js";
import { loadConfig } from "../../src/config.js";
import { openDb, saveBootstrap, saveReading, upsertTokens } from "../../src/engine/db.js";
import type { Hex } from "../../src/engine/types.js";
import { MCP_TOOLS, mcpTexts } from "../../src/mcp/routes.js";
import { openUsageDb } from "../../src/usage/counter.js";
import { usageFromConfig } from "../../src/usage/setup.js";
import { v1Deps } from "../../src/v1/setup.js";
import { walletLookup, type LookupLimits } from "../../src/wallet/lookup.js";
import type { TrustConfig } from "../../src/web/client.js";
import { ogText } from "../../src/web/og-text.js";
import { buildServer } from "../../src/web/server.js";

const trust = loadConfig<{ trust: TrustConfig }>("limits").trust;
const TOKEN = "0xb20000000000000000000078ee7ce2fe4908108c" as Hex;
const WAD = 10n ** 18n;
const OUT = "203.0.113.7";
const ORIGIN = "https://pegang.example";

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
const dist = mkdtempSync(join(tmpdir(), "pegang-mcp-"));
writeFileSync(join(dist, "index.html"), "<!doctype html><head><title>t</title></head>");
afterAll(() => rmSync(dist, { recursive: true, force: true }));

const v1 = v1Deps();
const ask = askConfig();

async function server(o: { perMinute?: number; askPerDay?: number; mcp?: boolean } = {}) {
  const db = seeded();
  const usage = usageFromConfig(openUsageDb(":memory:"));
  let modelCalls = 0;
  const app = await buildServer({
    db,
    lookup: walletLookup({ ...loadConfig<{ lookup: LookupLimits }>("limits").lookup, per_ip_per_minute: 1000, cache_s: 60 }, async (w) => ({ wallet: w, block: "130", tokens: [held], noteKey: "position.notCounted" })),
    trust,
    flags: { us_block_mint: true, mint_ui: false, ask: true },
    feedLimit: 10,
    explorer: "https://example.invalid",
    webDist: dist,
    nowS: () => 2000,
    og: { publicUrl: ORIGIN, text: ogText() },
    v1: { ...v1, limits: { ...v1.limits, per_ip_per_minute: o.perMinute ?? 1000 } },
    ...(o.mcp === false ? {} : { mcp: mcpTexts() }),
    usage,
    ask: (ip) => ({
      answer: answerDeps(ask, async () => {
        modelCalls += 1;
        return { role: "assistant", content: "The multiplier is read from the token contract." };
      }, { wallet: async () => ({}), token: () => null, events: () => null }),
      limits: { ...ask, per_ip_day_no_pass: o.askPerDay ?? 100 },
      origin: ORIGIN,
      ip,
      hasPass: async () => false,
    }),
  });
  return { app, usage, modelCalls: () => modelCalls };
}

type App = Awaited<ReturnType<typeof server>>["app"];
let rpcId = 0;
async function rpc(app: App, method: string, params: unknown = {}, headers: Record<string, string> = {}) {
  rpcId += 1;
  const res = await app.inject({
    method: "POST",
    url: "/mcp",
    remoteAddress: OUT,
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    payload: JSON.stringify({ jsonrpc: "2.0", id: rpcId, method, params }),
  });
  return res;
}
async function call(app: App, name: string, args: Record<string, unknown>, headers: Record<string, string> = {}) {
  const res = await rpc(app, "tools/call", { name, arguments: args }, headers);
  expect(res.statusCode).toBe(200);
  const r = (res.json() as { result: { content: { type: string; text: string }[]; isError?: boolean } }).result;
  expect(r.content).toHaveLength(1);
  return { body: JSON.parse(r.content[0]!.text) as unknown, isError: r.isError === true };
}
const v1Get = async (app: App, url: string) => (await app.inject({ url, remoteAddress: "198.51.100.20" })).json() as unknown;

describe("MCP tools", () => {
  it("lists exactly the four read-only tools", async () => {
    const { app } = await server();
    const init = await rpc(app, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } });
    expect(init.statusCode).toBe(200);
    expect((init.json() as { result: { serverInfo: { name: string } } }).result.serverInfo.name).toBe(mcpTexts().name);
    const res = await rpc(app, "tools/list");
    const tools = (res.json() as { result: { tools: { name: string; annotations?: { readOnlyHint?: boolean } }[] } }).result.tools;
    expect(tools.map((t) => t.name).sort()).toEqual(["ask", "notices", "token_multiplier", "wallet_units"]);
    expect([...MCP_TOOLS].sort()).toEqual(tools.map((t) => t.name).sort());
    for (const t of tools) expect(t.annotations?.readOnlyHint, t.name).toBe(true);
    for (const t of tools) expect(t.name).not.toMatch(/mint|join|leave|collect|send|sign|write|follow|receipt|pass/);
  });

  it("answers what the /v1 route answers", async () => {
    const { app } = await server();
    const w = "0x1111111111111111111111111111111111111111";
    expect(await call(app, "wallet_units", { address: w })).toEqual({ body: await v1Get(app, `/v1/wallet/${w}`), isError: false });
    expect(await call(app, "token_multiplier", { symbol: "NVDAc" })).toEqual({ body: await v1Get(app, "/v1/multiplier/NVDAc"), isError: false });
    expect(await call(app, "notices", { since: 1 })).toEqual({ body: await v1Get(app, "/v1/notices?since=1"), isError: false });
    expect(await call(app, "notices", {})).toEqual({ body: await v1Get(app, "/v1/notices?since=0"), isError: false });
    const direct = (await app.inject({ method: "POST", url: "/v1/ask", headers: { origin: ORIGIN }, payload: { question: "What is a multiplier?", lang: "en" }, remoteAddress: "198.51.100.21" })).json() as unknown;
    expect(await call(app, "ask", { question: "What is a multiplier?", lang: "en" })).toEqual({ body: direct, isError: false });
  });

  it("passes /v1 errors through as tool errors", async () => {
    const { app } = await server();
    expect(await call(app, "token_multiplier", { symbol: "ZZZc" })).toEqual({ body: { error: "unknown_token" }, isError: true });
    expect(await call(app, "wallet_units", { address: "0x12" })).toEqual({ body: { error: "invalid_address" }, isError: true });
    expect(await call(app, "notices", { since: -1 })).toEqual({ body: { error: "invalid_since" }, isError: true });
  });

  it("keeps the /v1 minute limit and the Tanya Pegang day limit on the caller's IP", async () => {
    const { app } = await server({ perMinute: 2 });
    expect((await app.inject({ url: "/v1/tokens", remoteAddress: OUT })).statusCode).toBe(200);
    expect((await app.inject({ url: "/v1/tokens", remoteAddress: OUT })).statusCode).toBe(200);
    const limited = await call(app, "token_multiplier", { symbol: "NVDAc" });
    expect(limited).toMatchObject({ isError: true, body: { error: "limited" } });
    const day = await server({ askPerDay: 1 });
    expect((await call(day.app, "ask", { question: "What is a multiplier?" })).isError).toBe(false);
    expect(await call(day.app, "ask", { question: "What is a multiplier?" })).toEqual({ body: { error: "limited" }, isError: true });
    expect(day.modelCalls()).toBe(1);
  });

  it("limits POST /mcp itself per client IP per minute", async () => {
    const { app } = await server({ perMinute: 2 });
    expect((await rpc(app, "tools/list")).statusCode).toBe(200);
    expect((await rpc(app, "tools/list")).statusCode).toBe(200);
    const third = await rpc(app, "tools/list");
    expect(third.statusCode).toBe(429);
    expect(Number(third.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("answers 405 to GET and DELETE (stateless) and is absent without the texts", async () => {
    const { app } = await server();
    expect((await app.inject({ url: "/mcp" })).statusCode).toBe(405);
    expect((await app.inject({ method: "DELETE", url: "/mcp" })).statusCode).toBe(405);
    const off = await server({ mcp: false });
    expect((await off.app.inject({ method: "POST", url: "/mcp", payload: {} })).statusCode).toBe(404);
  });
});

describe("MCP usage counts (KP28)", () => {
  it("counts one mcp_calls per answered tools/call and nothing for tools/list, measuring or errors", async () => {
    const { app, usage } = await server();
    await rpc(app, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } });
    await rpc(app, "tools/list");
    expect(usage.summary().today).toEqual({ wallet_lookups: 0, v1_calls_program: 0, skill_fetches: 0, mcp_calls: 0, x402_settled: 0 });
    await call(app, "token_multiplier", { symbol: "NVDAc" });
    expect(usage.summary().today).toEqual({ wallet_lookups: 0, v1_calls_program: 0, skill_fetches: 0, mcp_calls: 1, x402_settled: 0 });
    await call(app, "token_multiplier", { symbol: "NVDAc" }, { "x-pegang-measure": "1" });
    await call(app, "token_multiplier", { symbol: "ZZZc" });
    expect(usage.summary().today.mcp_calls).toBe(1);
    await call(app, "notices", { since: 0 });
    expect(usage.summary().today).toEqual({ wallet_lookups: 0, v1_calls_program: 0, skill_fetches: 0, mcp_calls: 2, x402_settled: 0 });
  });
});
