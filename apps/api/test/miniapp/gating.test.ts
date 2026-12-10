// Mini app notifications stay behind flags.json miniapp_notify (J2m, ADR 0067): off = no webhookUrl in the manifest, no
// routes, meta.miniappNotify false and connect-src unchanged; on = all of them present.
import { domainMiniAppConfigSchema } from "@farcaster/miniapp-core";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { openDb } from "../../src/engine/db.js";
import { hostAllowed } from "../../src/miniapp/notify.js";
import { MiniappStore, openMiniappDb } from "../../src/miniapp/store.js";
import type { TrustConfig } from "../../src/web/client.js";
import { miniappDeps, miniappManifest, withMiniappFrames } from "../../src/web/miniapp.js";
import { buildServer } from "../../src/web/server.js";
import { issuer } from "./helpers.js";

const limits = loadConfig<{ trust: TrustConfig; web: { public_url: string } }>("limits");
const URL_ = limits.web.public_url;

const server = (notify: boolean) =>
  buildServer({
    db: openDb(":memory:"),
    lookup: async () => ({ status: "limited", retryAfterS: 1 }),
    trust: limits.trust,
    flags: { us_block_mint: true, mint_ui: false, miniapp: true, miniapp_notify: notify },
    feedLimit: 10,
    explorer: "https://example.invalid",
    webDist: null,
    miniapp: miniappDeps(URL_, notify),
    miniappNotify: {
      webhookPath: "/miniapp/webhook",
      store: new MiniappStore(openMiniappDb(":memory:")),
      keyActive: async () => true,
      jwks: issuer().jwks,
      issuer: "https://auth.farcaster.xyz",
      domain: new URL(URL_).hostname,
      allowed: hostAllowed(["farcaster.xyz"]),
      tokens: () => ({}),
      limits: { max_follows: 2, per_ip_per_minute: 10, body_bytes: 4096 },
    },
  });

describe("mini app notification flag (J2m)", () => {
  it("puts webhookUrl in a schema-valid manifest only while notifications are on", () => {
    expect(miniappManifest(miniappDeps(URL_))).not.toHaveProperty("webhookUrl");
    const m = miniappManifest(miniappDeps(URL_, true));
    expect(m.webhookUrl).toBe(`${URL_}/miniapp/webhook`);
    expect(domainMiniAppConfigSchema.safeParse(m).success).toBe(true);
  });

  it("registers no route and reports off in /api/meta while the flag is off", async () => {
    const app = await server(false);
    expect((await app.inject({ method: "POST", url: "/miniapp/webhook", payload: {} })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/api/meta" })).json().miniappNotify).toBe(false);
    await app.close();
  });

  it("registers the routes and reports on while the flag is on", async () => {
    const app = await server(true);
    expect((await app.inject({ method: "POST", url: "/miniapp/webhook", payload: {} })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/miniapp/me" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/meta" })).json().miniappNotify).toBe(true);
    await app.close();
  });

  it("opens connect-src to the Quick Auth issuer only when asked", () => {
    const base = { "connect-src": ["'self'"], "frame-ancestors": ["'none'"] };
    expect(withMiniappFrames(base, [])["connect-src"]).toEqual(["'self'"]);
    expect(withMiniappFrames(base, [], ["https://auth.farcaster.xyz"])["connect-src"]).toEqual(["'self'", "https://auth.farcaster.xyz"]);
  });
});
