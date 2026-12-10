import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { registerMiniappNotify } from "../../src/miniapp/routes.js";
import { hostAllowed } from "../../src/miniapp/notify.js";
import { MiniappStore, openMiniappDb } from "../../src/miniapp/store.js";
import { appKey, issuer } from "./helpers.js";

const ISS = "https://auth.farcaster.xyz";
const DOMAIN = "pegang.example";
const NVDA = "0x00000000000000000000000000000000000000aa";
const URL_ = "https://api.farcaster.xyz/v1/frame-notifications";
const nowS = () => 1_800_000_000;

async function setup(over: { keyActive?: (fid: number) => Promise<boolean>; perMinute?: number } = {}) {
  const db = openMiniappDb(":memory:");
  const store = new MiniappStore(db);
  const qa = issuer();
  const app = Fastify();
  registerMiniappNotify(app, {
    webhookPath: "/miniapp/webhook",
    store,
    keyActive: over.keyActive ?? (async () => true),
    jwks: qa.jwks,
    issuer: ISS,
    domain: DOMAIN,
    allowed: hostAllowed(["farcaster.xyz"]),
    tokens: () => ({ [NVDA]: { symbol: "NVDAc" } }),
    limits: { max_follows: 2, per_ip_per_minute: over.perMinute ?? 100, body_bytes: 4096 },
    ip: () => "203.0.113.9",
    nowS,
  });
  const auth = (fid: number) => ({ authorization: `Bearer ${qa.jwt({ iss: ISS, aud: DOMAIN, sub: fid, exp: nowS() + 600 })}` });
  const rows = () => (["mn_tokens", "mn_follows", "mn_sent"] as const).map((t) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n);
  return { app, store, auth, rows };
}

const added = (url = URL_) => ({ event: "miniapp_added", notificationDetails: { url, token: "tok-1" } });

describe("mini app notification routes (J2m)", () => {
  it("stores a host token from a signed miniapp_added and drops it on notifications_disabled", async () => {
    const { app, store, rows } = await setup();
    const k = appKey();
    const r = await app.inject({ method: "POST", url: "/miniapp/webhook", payload: k.event(9, added()) });
    expect(r.statusCode).toBe(200);
    expect(store.hasToken(9)).toBe(true);
    const off = await app.inject({ method: "POST", url: "/miniapp/webhook", payload: k.event(9, { event: "notifications_disabled" }) });
    expect(off.statusCode).toBe(200);
    expect(rows()[0]).toBe(0);
  });

  it("answers 401 for a forged signature or an inactive key and stores nothing", async () => {
    const k = appKey();
    const { app, rows } = await setup({ keyActive: async () => false });
    expect((await app.inject({ method: "POST", url: "/miniapp/webhook", payload: k.event(9, added()) })).statusCode).toBe(401);
    const body = k.event(9, added());
    const forged = { ...body, header: Buffer.from(JSON.stringify({ fid: 10, type: "app_key", key: k.key })).toString("base64url") };
    const s = await setup();
    expect((await s.app.inject({ method: "POST", url: "/miniapp/webhook", payload: forged })).statusCode).toBe(401);
    expect(rows()).toEqual([0, 0, 0]);
    expect(s.rows()).toEqual([0, 0, 0]);
  });

  it("refuses a notification URL outside the allowed hosts (the server never posts to a stranger's address)", async () => {
    const { app, rows } = await setup();
    const r = await app.inject({ method: "POST", url: "/miniapp/webhook", payload: appKey().event(9, added("https://169.254.169.254.nip.io/x")) });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: "notification_host" });
    expect(rows()[0]).toBe(0);
  });

  it("answers 503 when the registry cannot be read, so the host retries", async () => {
    const { app } = await setup({ keyActive: async () => Promise.reject(new Error("rpc")) });
    expect((await app.inject({ method: "POST", url: "/miniapp/webhook", payload: appKey().event(9, added()) })).statusCode).toBe(503);
  });

  it("follows by symbol for the Quick Auth fid, caps follows, and needs a valid token", async () => {
    const { app, auth } = await setup();
    expect((await app.inject({ method: "POST", url: "/miniapp/follows", payload: { symbol: "NVDAc", on: true } })).statusCode).toBe(401);
    const r = await app.inject({ method: "POST", url: "/miniapp/follows", headers: auth(5), payload: { symbol: "nvdac", on: true } });
    expect(r.json()).toEqual({ fid: 5, follows: ["NVDAc"], notifications: false });
    expect((await app.inject({ method: "POST", url: "/miniapp/follows", headers: auth(5), payload: { symbol: "ZZZc", on: true } })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/miniapp/me", headers: auth(6) })).json()).toEqual({ fid: 6, follows: [], notifications: false });
    const off = await app.inject({ method: "POST", url: "/miniapp/follows", headers: auth(5), payload: { symbol: "NVDAc", on: false } });
    expect(off.json().follows).toEqual([]);
  });

  it("deletes every row for the fid on DELETE /miniapp/me and leaves other fids alone", async () => {
    const { app, auth, store, rows } = await setup();
    const k = appKey();
    await app.inject({ method: "POST", url: "/miniapp/webhook", payload: k.event(5, added()) });
    await app.inject({ method: "POST", url: "/miniapp/webhook", payload: k.event(6, added()) });
    await app.inject({ method: "POST", url: "/miniapp/follows", headers: auth(5), payload: { symbol: "NVDAc", on: true } });
    store.countSent(5, "2027-01-01");
    expect(rows()).toEqual([2, 1, 1]);
    const r = await app.inject({ method: "DELETE", url: "/miniapp/me", headers: auth(5) });
    expect(r.json()).toEqual({ removed: 3 });
    expect(rows()).toEqual([1, 0, 0]);
    expect(store.hasToken(6)).toBe(true);
  });

  it("limits requests per client per minute", async () => {
    const { app } = await setup({ perMinute: 1 });
    await app.inject({ method: "GET", url: "/miniapp/me" });
    expect((await app.inject({ method: "GET", url: "/miniapp/me" })).statusCode).toBe(429);
  });
});
