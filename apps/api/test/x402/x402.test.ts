// Optional x402 past the free limit (J2j, ADR 0064). Free access does not change: inside the minute limit no request reaches the
// payment code, even with the facilitator down. Past it, with flags.x402 on, the answer is 402 with the terms from limits.json
// (Base Sepolia testnet) instead of 429; a signed payment is verified, answered and settled once; a refused payment is not served; a
// miss (404) is not settled; a paid MCP call is answered without its inner /v1 call asking for a second payment. Settled payments
// from project wallets are not counted. The facilitator is a stand-in and the payment is signed with a key made for the test.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { FacilitatorClient } from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm";
import { wrapFetchWithPaymentFromConfig } from "@x402/fetch";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { insertNotice, openNoticeTables } from "../../src/agent/store.js";
import { loadConfig } from "../../src/config.js";
import { openDb, upsertTokens } from "../../src/engine/db.js";
import type { Hex } from "../../src/engine/types.js";
import { mcpTexts } from "../../src/mcp/routes.js";
import { openUsageDb } from "../../src/usage/counter.js";
import { projectWallets, usageFromConfig } from "../../src/usage/setup.js";
import { openApi } from "../../src/v1/docs.js";
import { skillValues, v1Deps, x402Doc } from "../../src/v1/setup.js";
import { walletLookup, type LookupLimits } from "../../src/wallet/lookup.js";
import type { TrustConfig } from "../../src/web/client.js";
import { ogText } from "../../src/web/og-text.js";
import { buildServer } from "../../src/web/server.js";
import {
  parseX402Config,
  x402Config,
  x402Texts,
} from "../../src/x402/config.js";

const trust = loadConfig<{ trust: TrustConfig }>("limits").trust;
const TOKEN = "0xb20000000000000000000078ee7ce2fe4908108c" as Hex;
const OUT = "203.0.113.9";
const OTHER = "198.51.100.44";
const ORIGIN = "https://pegang.example";
const TX = `0x${"cd".repeat(32)}`;
const cfg = x402Config();

const dist = mkdtempSync(join(tmpdir(), "pegang-x402-"));
writeFileSync(
  join(dist, "index.html"),
  "<!doctype html><head><title>t</title></head>",
);
afterAll(() => rmSync(dist, { recursive: true, force: true }));

function seeded() {
  const db = openDb(":memory:");
  upsertTokens(
    db,
    [
      {
        address: TOKEN,
        symbol: "NVDAc",
        name: "Fixture Corp",
        decimals: 8,
        first_mint_date: null,
        api_multiplier: null,
        nav_price: null,
        nav_price_updated_at: null,
        paused_features: null,
        monitored: 1,
      },
    ],
    "2026-11-15T00:00:00Z",
  );
  openNoticeTables(db);
  insertNotice(
    db,
    {
      kind: 2,
      token: TOKEN,
      symbol: "NVDAc",
      ref: "a",
      before: "1",
      after: "2",
      block: "100",
      timestamp: 1000,
      source: "chain",
    },
    "offchain",
    "2026-11-15T00:00:00Z",
  );
  return db;
}

function fakeFacilitator(
  o: { valid?: boolean; down?: boolean; payer?: string } = {},
) {
  const calls = { verify: 0, settle: 0, supported: 0 };
  const client: FacilitatorClient = {
    verify: async (payload) => {
      calls.verify += 1;
      const payer = (payload.payload as { authorization?: { from?: string } })
        .authorization?.from;
      return o.valid === false
        ? {
            isValid: false,
            invalidReason: "invalid_signature",
            ...(payer ? { payer } : {}),
          }
        : { isValid: true, ...(payer ? { payer } : {}) };
    },
    settle: async (payload, requirements) => {
      calls.settle += 1;
      const payer =
        o.payer ??
        (payload.payload as { authorization?: { from?: string } }).authorization
          ?.from;
      return {
        success: true,
        transaction: TX,
        network: requirements.network,
        ...(payer ? { payer } : {}),
      };
    },
    getSupported: async () => {
      calls.supported += 1;
      if (o.down) throw new Error("facilitator down");
      return {
        kinds: [
          {
            x402Version: 2,
            scheme: "exact",
            network: cfg.network as `${string}:${string}`,
          },
        ],
        extensions: [],
        signers: {},
      };
    },
  };
  return { client, calls };
}

async function server(
  o: {
    x402?: boolean;
    perMinute?: number;
    facilitator?: ReturnType<typeof fakeFacilitator>;
  } = {},
) {
  const on = o.x402 ?? true;
  const fac = o.facilitator ?? fakeFacilitator();
  const usage = usageFromConfig(openUsageDb(":memory:"));
  const v1 = v1Deps(undefined, on);
  const app = await buildServer({
    db: seeded(),
    lookup: walletLookup(
      {
        ...loadConfig<{ lookup: LookupLimits }>("limits").lookup,
        per_ip_per_minute: 1000,
        cache_s: 60,
      },
      async (w) => ({
        wallet: w,
        block: "130",
        tokens: [],
        noteKey: "position.notCounted",
      }),
    ),
    trust,
    flags: { us_block_mint: true, mint_ui: false, x402: on },
    feedLimit: 10,
    explorer: "https://example.invalid",
    webDist: dist,
    nowS: () => 2000,
    og: { publicUrl: ORIGIN, text: ogText() },
    v1: {
      ...v1,
      limits: { ...v1.limits, per_ip_per_minute: o.perMinute ?? 2 },
    },
    mcp: mcpTexts(),
    usage,
    x402: { config: cfg, texts: x402Texts(), facilitator: fac.client },
  });
  return { app, usage, calls: fac.calls };
}
type App = Awaited<ReturnType<typeof server>>["app"];

const get = (
  app: App,
  url: string,
  ip = OUT,
  headers: Record<string, string> = {},
) => app.inject({ method: "GET", url, remoteAddress: ip, headers });

/** A fetch that goes through app.inject, so the x402 client can pay the app without a socket. */
function viaInject(app: App, ip = OUT): typeof fetch {
  return async (input, init) => {
    const req = new Request(input as Request | string, init);
    const u = new URL(req.url);
    const headers: Record<string, string> = {};
    req.headers.forEach((v, k) => (headers[k] = v));
    const body = req.method === "GET" ? undefined : await req.text();
    const res = await app.inject({
      method: req.method as "GET" | "POST",
      url: u.pathname + u.search,
      headers,
      remoteAddress: ip,
      ...(body ? { payload: body } : {}),
    });
    const out = new Headers();
    for (const [k, v] of Object.entries(res.headers))
      if (v != null) out.set(k, Array.isArray(v) ? v.join(", ") : String(v));
    return new Response(res.body, { status: res.statusCode, headers: out });
  };
}
const payingFetch = (app: App) =>
  wrapFetchWithPaymentFromConfig(viaInject(app), {
    schemes: [
      {
        network: cfg.network as `${string}:${string}`,
        client: new ExactEvmScheme(privateKeyToAccount(generatePrivateKey())),
      },
    ],
  });

const terms = (header: unknown) =>
  JSON.parse(Buffer.from(String(header), "base64").toString("utf8")) as {
    x402Version: number;
    resource: { url: string };
    accepts: Record<string, unknown>[];
  };

async function useFreeLimit(app: App, n = 2) {
  for (let i = 0; i < n; i += 1)
    expect((await get(app, "/v1/tokens")).statusCode).toBe(200);
}

describe("x402 off", () => {
  it("keeps 429 past the free limit and the documents say so", async () => {
    const { app, calls } = await server({ x402: false });
    await useFreeLimit(app);
    const res = await get(app, "/v1/tokens");
    expect(res.statusCode).toBe(429);
    expect(res.headers["payment-required"]).toBeUndefined();
    expect(calls.supported + calls.verify + calls.settle).toBe(0);
    const skill = (await get(app, "/skill.md", OTHER)).body;
    expect(skill).toContain("A 429 answer carries");
    expect(skill).not.toContain("x402");
    expect(
      JSON.stringify((await get(app, "/openapi.json", OTHER)).json()),
    ).not.toContain("PaymentRequired");
  });
});

describe("x402 on", () => {
  it("leaves the free limit as it is: no payment code inside it, even with the facilitator down", async () => {
    const fac = fakeFacilitator({ down: true });
    const { app } = await server({ facilitator: fac });
    const before = fac.calls.supported;
    await useFreeLimit(app);
    expect((await get(app, "/v1/notices?since=0", OTHER)).statusCode).toBe(200);
    expect(fac.calls.verify + fac.calls.settle).toBe(0);
    // A payment header inside the free limit is not verified and not charged.
    expect(
      (
        await get(app, "/v1/tokens", "192.0.2.10", {
          "payment-signature": "e30=",
        })
      ).statusCode,
    ).toBe(200);
    expect(fac.calls.verify + fac.calls.settle).toBe(0);
    expect(fac.calls.supported).toBe(before);
  });

  it("answers 402 with the terms from limits.json past the free limit, instead of 429", async () => {
    const { app, calls } = await server();
    await useFreeLimit(app);
    const res = await get(app, "/v1/tokens");
    expect(res.statusCode).toBe(402);
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    const t = terms(res.headers["payment-required"]);
    expect(t.x402Version).toBe(2);
    expect(t.resource.url).toBe(`${ORIGIN}/v1`);
    expect(t.accepts).toHaveLength(1);
    expect(t.accepts[0]).toMatchObject({
      scheme: "exact",
      network: "eip155:84532",
      payTo: cfg.payTo,
      amount: String(Math.round(cfg.priceUsd * 1_000_000)),
      maxTimeoutSeconds: cfg.maxTimeoutS,
    });
    expect(res.json()).toMatchObject({
      error: "payment_required",
      testnet: true,
      network: "eip155:84532",
      priceUsd: cfg.priceUsd,
      freePerMinute: 2,
    });
    expect(res.json().message).toContain("Base Sepolia (testnet)");
    expect(calls.settle).toBe(0);
    // Another client IP still has its free calls.
    expect((await get(app, "/v1/tokens", OTHER)).statusCode).toBe(200);
  });

  it("answers a signed payment past the limit with the same body and settles it once", async () => {
    const { app, calls, usage } = await server();
    const free = (await get(app, "/v1/tokens")).body;
    await get(app, "/v1/tokens");
    const res = await payingFetch(app)(`${ORIGIN}/v1/tokens`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(free);
    expect(calls.verify).toBe(1);
    expect(calls.settle).toBe(1);
    expect(res.headers.get("payment-response")).toBeTruthy();
    expect(usage.summary().today.x402_settled).toBe(1);
  });

  it("does not serve a payment the facilitator refuses", async () => {
    const fac = fakeFacilitator({ valid: false });
    const { app, usage } = await server({ facilitator: fac });
    await useFreeLimit(app);
    const res = await payingFetch(app)(`${ORIGIN}/v1/tokens`);
    expect(res.status).toBe(402);
    expect(fac.calls.settle).toBe(0);
    expect(usage.summary().today.x402_settled).toBe(0);
  });

  it("does not settle a miss", async () => {
    const { app, calls } = await server();
    await useFreeLimit(app);
    const res = await payingFetch(app)(`${ORIGIN}/v1/token/NOPEc`);
    expect(res.status).toBe(404);
    expect(calls.settle).toBe(0);
  });

  it("answers 502 for the paid request alone when the facilitator is down", async () => {
    const fac = fakeFacilitator({ down: true });
    const { app } = await server({ facilitator: fac });
    await useFreeLimit(app);
    expect((await get(app, "/v1/tokens")).statusCode).toBe(502);
    expect((await get(app, "/v1/tokens", OTHER)).statusCode).toBe(200);
  });

  it("does not count a payment from a project wallet", async () => {
    const own = projectWallets()[0] ?? "";
    expect(own).toMatch(/^0x[0-9a-fA-F]{40}$/);
    const fac = fakeFacilitator({ payer: own });
    const { app, usage } = await server({ facilitator: fac });
    await useFreeLimit(app);
    expect((await payingFetch(app)(`${ORIGIN}/v1/tokens`)).status).toBe(200);
    expect(fac.calls.settle).toBe(1);
    expect(usage.summary().today.x402_settled).toBe(0);
  });

  it("applies the same rule to the MCP route, and a paid call is not asked to pay again inside", async () => {
    const { app, calls } = await server({ perMinute: 1 });
    const call = (id: number) => ({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: "notices", arguments: { since: 0 } },
    });
    const mcpHeaders = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };
    const first = await app.inject({
      method: "POST",
      url: "/mcp",
      remoteAddress: OUT,
      headers: mcpHeaders,
      payload: JSON.stringify(call(1)),
    });
    expect(first.statusCode).toBe(200);
    const over = await app.inject({
      method: "POST",
      url: "/mcp",
      remoteAddress: OUT,
      headers: mcpHeaders,
      payload: JSON.stringify(call(2)),
    });
    expect(over.statusCode).toBe(402);
    expect(terms(over.headers["payment-required"]).resource.url).toBe(
      `${ORIGIN}/mcp`,
    );
    const paid = await payingFetch(app)(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: mcpHeaders,
      body: JSON.stringify(call(3)),
    });
    expect(paid.status).toBe(200);
    const r = (await paid.json()) as {
      result: { content: { text: string }[]; isError?: boolean };
    };
    expect(r.result.isError).not.toBe(true);
    expect(JSON.parse(r.result.content[0]!.text)).toMatchObject({ since: 0 });
    expect(calls.settle).toBe(1);
  });

  it("does not let a forged inner header skip the free limit", async () => {
    const { app } = await server();
    await useFreeLimit(app);
    expect(
      (
        await get(app, "/v1/tokens", OUT, {
          "x-pegang-inner-paid": "0".repeat(48),
        })
      ).statusCode,
    ).toBe(402);
  });

  it("describes the 402 in skill.md and openapi.json", async () => {
    const { app } = await server();
    const skill = (await get(app, "/skill.md", OTHER)).body;
    expect(skill).toContain("HTTP 402");
    expect(skill).toContain("Base Sepolia (testnet)");
    expect(skill).not.toMatch(/\{\{\w+\}\}/);
    const doc = (await get(app, "/openapi.json", OTHER)).json() as {
      paths: Record<
        string,
        Record<string, { responses: Record<string, unknown> }>
      >;
      "x-x402": Record<string, unknown>;
    };
    expect(doc.paths["/v1/tokens"]!.get!.responses["402"]).toBeDefined();
    expect(doc.paths["/mcp"]!.post!.responses["402"]).toBeDefined();
    expect(doc["x-x402"]).toMatchObject({
      network: "eip155:84532",
      testnet: true,
      asset: "USDC",
      scheme: "exact",
    });
  });
});

describe("x402 config", () => {
  it("accepts Base Sepolia testnet only", () => {
    const raw = loadConfig<{ x402: Record<string, unknown> }>("limits").x402;
    expect(() => parseX402Config(raw)).not.toThrow();
    expect(() => parseX402Config({ ...raw, network: "eip155:8453" })).toThrow();
    expect(() => parseX402Config({ ...raw, testnet: false })).toThrow();
    expect(() => parseX402Config({ ...raw, payTo: "0x12" })).toThrow();
  });

  it("pays to the existing mainnet deployer address", () => {
    const deployer = loadConfig<{ wallets: { deployer: string } }>("mainnet")
      .wallets.deployer;
    expect(cfg.payTo.toLowerCase()).toBe(deployer.toLowerCase());
  });

  it("fills the document texts from content/api/x402.json", () => {
    expect(x402Doc(false)).toBeNull();
    expect(x402Doc(true)?.description).toContain(String(cfg.priceUsd));
    expect(skillValues(undefined, false).overLimit).toBe(x402Texts().skillOff);
    expect(openApi("u", 1)["x-x402"]).toBeUndefined();
  });
});
