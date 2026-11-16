// Wallet sessions, briefings and inbox routes (PRD 4.6.3, 4.14), offline: signatures by throwaway keys made per run,
// notices in an in-memory engine database, balances from a fake archive reader.
import Fastify, { type FastifyInstance } from "fastify";
import { verifyMessage } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createSiweMessage, parseSiweMessage } from "viem/siwe";
import { describe, expect, it } from "vitest";
import { insertNotice, openNoticeTables } from "../../src/agent/store.js";
import { openDb } from "../../src/engine/db.js";
import type { Hex } from "../../src/engine/types.js";
import { briefingsFor } from "../../src/inbox/briefing.js";
import { registerInboxRoutes } from "../../src/inbox/routes.js";
import { cookieValue, openSessionDb, Sessions } from "../../src/inbox/session.js";
import { inboxLimits } from "../../src/inbox/setup.js";

const ORIGIN = "https://pegang.example";
const CHAIN = 8453;
const NVDA = "0xb200000000000000000000000000000000000001" as Hex;
const AAPL = "0xb200000000000000000000000000000000000002" as Hex;
const limits = { ...inboxLimits(), kinds: [2, 3, 4, 5], lookback_days: 30, max_briefings: 50, units_dp: 4, nonce_ttl_s: 600, nonces_per_ip_per_minute: 5 };
const verify = (address: Hex, message: string, signature: Hex) => verifyMessage({ address, message, signature });
const NOW = 1_763_300_000;
const WAD = 10n ** 18n;

function engine() {
  const db = openDb(":memory:");
  openNoticeTables(db);
  const at = new Date(NOW * 1000).toISOString();
  // PRD 4.6.3 example: 0.4200 tokens, multiplier 1 -> 1.0005, units 0.4200 -> 0.4202.
  insertNotice(db, { kind: 3, token: NVDA, symbol: "NVDAc", ref: "500", before: WAD.toString(), after: ((WAD * 10005n) / 10000n).toString(), block: "500", timestamp: NOW - 3600, source: "chain" }, "offchain", at);
  insertNotice(db, { kind: 2, token: AAPL, symbol: "AAPLc", ref: "x", before: WAD.toString(), after: (2n * WAD).toString(), block: "600", timestamp: NOW - 60, effectiveAt: String(NOW + 86_400), source: "chain" }, "offchain", at);
  insertNotice(db, { kind: 1, token: NVDA, symbol: "NVDAc", ref: "minted", before: null, after: "NVDAc", block: "10", timestamp: NOW - 60, source: "chain" }, "offchain", at);
  insertNotice(db, { kind: 3, token: NVDA, symbol: "NVDAc", ref: "100", before: WAD.toString(), after: WAD.toString(), block: "100", timestamp: NOW - 90 * 86_400, source: "chain" }, "offchain", at);
  return db;
}

function setup(o: { clubs?: Record<string, Hex[]>; balances?: Record<string, bigint>; now?: { s: number } } = {}) {
  const now = o.now ?? { s: NOW };
  const db = engine();
  const sessionDb = openSessionDb(":memory:");
  const sessions = new Sessions(sessionDb, { origin: ORIGIN, chainId: CHAIN, statement: "Sign in." }, limits, verify, () => now.s);
  const app = Fastify();
  registerInboxRoutes(app, {
    db,
    sessions,
    limits,
    origin: ORIGIN,
    ip: () => "203.0.113.9",
    nowS: () => now.s,
    briefing: {
      clubs: async (a) => o.clubs?.[a.toLowerCase()] ?? null,
      balanceAt: async (w, t, b) => o.balances?.[`${w.toLowerCase()}:${t}:${b}`] ?? 0n,
    },
  });
  return { app, sessions, now, db };
}

const post = (app: FastifyInstance, url: string, body: unknown, headers: Record<string, string> = {}) =>
  app.inject({ method: "POST", url, payload: body as object, headers: { origin: ORIGIN, ...headers } });

async function signIn(app: FastifyInstance, key = generatePrivateKey(), edit: (m: string) => string = (m) => m) {
  const account = privateKeyToAccount(key);
  const n = await post(app, "/api/session/nonce", { address: account.address });
  const message = edit((n.json() as { message: string }).message);
  const signature = await account.signMessage({ message });
  const res = await post(app, "/api/session", { message, signature });
  const cookie = cookieValue(String(res.headers["set-cookie"] ?? "").split(";")[0], limits.cookie);
  return { res, account, message, signature, cookie: cookie ? `${limits.cookie}=${cookie}` : "" };
}

describe("wallet session (EIP-4361)", () => {
  it("signs in with a single-use nonce bound to the domain and sets an HttpOnly cookie", async () => {
    const { app } = setup();
    const s = await signIn(app);
    expect(s.res.statusCode).toBe(200);
    const m = parseSiweMessage(s.message);
    expect(m.domain).toBe("pegang.example");
    expect(m.uri).toBe(ORIGIN);
    expect(m.chainId).toBe(CHAIN);
    const set = String(s.res.headers["set-cookie"]);
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/SameSite=Strict/);
    expect(set).toMatch(/Secure/);
    expect(set).toMatch(new RegExp(`Max-Age=${limits.session_days * 86_400}`));
    const who = await app.inject({ url: "/api/session", headers: { cookie: s.cookie } });
    expect(who.json()).toEqual({ address: s.account.address.toLowerCase() });
  });

  it("refuses a nonce used a second time", async () => {
    const { app } = setup();
    const s = await signIn(app);
    const again = await post(app, "/api/session", { message: s.message, signature: s.signature });
    expect(again.statusCode).toBe(401);
    expect(again.json()).toEqual({ error: "nonce" });
  });

  it("refuses a message for another domain, uri or chain even when signed", async () => {
    const { app } = setup();
    const domain = await signIn(app, undefined, (m) => m.replace("pegang.example wants", "evil.example wants"));
    expect(domain.res.json()).toEqual({ error: "domain" });
    const uri = await signIn(app, undefined, (m) => m.replace(`URI: ${ORIGIN}`, "URI: https://evil.example"));
    expect(uri.res.json()).toEqual({ error: "domain" });
    const chain = await signIn(app, undefined, (m) => m.replace(`Chain ID: ${CHAIN}`, "Chain ID: 1"));
    expect(chain.res.json()).toEqual({ error: "chain" });
  });

  it("refuses an expired nonce, a nonce issued to another address and a wrong signer", async () => {
    const { app, now } = setup();
    const a = privateKeyToAccount(generatePrivateKey());
    const n = (await post(app, "/api/session/nonce", { address: a.address })).json() as { message: string };
    now.s += limits.nonce_ttl_s + 1;
    const late = await post(app, "/api/session", { message: n.message, signature: await a.signMessage({ message: n.message }) });
    expect(late.json()).toEqual({ error: "nonce" });
    now.s = NOW;
    const n2 = (await post(app, "/api/session/nonce", { address: a.address })).json() as { message: string };
    const other = privateKeyToAccount(generatePrivateKey());
    const swapped = n2.message.replace(a.address, other.address);
    const wrong = await post(app, "/api/session", { message: swapped, signature: await other.signMessage({ message: swapped }) });
    expect(wrong.json()).toEqual({ error: "nonce" });
    const n3 = (await post(app, "/api/session/nonce", { address: a.address })).json() as { message: string };
    const forged = await post(app, "/api/session", { message: n3.message, signature: await other.signMessage({ message: n3.message }) });
    expect(forged.json()).toEqual({ error: "signature" });
  });

  it("refuses cross-origin writes and limits nonces per IP", async () => {
    const { app } = setup();
    const a = privateKeyToAccount(generatePrivateKey()).address;
    expect((await post(app, "/api/session/nonce", { address: a }, { origin: "https://evil.example" })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/api/session/nonce", payload: { address: a } })).statusCode).toBe(403);
    const codes = [];
    for (let i = 0; i <= limits.nonces_per_ip_per_minute; i += 1) codes.push((await post(app, "/api/session/nonce", { address: a })).statusCode);
    expect(codes.at(-1)).toBe(429);
    expect((await post(app, "/api/session/nonce", { address: "0x12" })).statusCode).toBe(400);
  });

  it("expires sessions after the configured days and signs out", async () => {
    const { app, now } = setup();
    const s = await signIn(app);
    now.s += limits.session_days * 86_400;
    expect((await app.inject({ url: "/api/session", headers: { cookie: s.cookie } })).json()).toEqual({ address: null });
    now.s = NOW;
    const t = await signIn(app);
    await app.inject({ method: "DELETE", url: "/api/session", headers: { cookie: t.cookie, origin: ORIGIN } });
    expect((await app.inject({ url: "/api/session", headers: { cookie: t.cookie } })).json()).toEqual({ address: null });
  });

  it("accepts a message the server did not write only if every bound field matches", async () => {
    const { sessions } = setup();
    const a = privateKeyToAccount(generatePrivateKey());
    const own = createSiweMessage({ domain: "pegang.example", address: a.address, uri: ORIGIN, version: "1", chainId: CHAIN, nonce: "abcdefgh12345678" });
    expect(await sessions.signIn(own, await a.signMessage({ message: own }))).toEqual({ ok: false, reason: "nonce" });
  });
});

describe("briefings", () => {
  const holder = privateKeyToAccount(generatePrivateKey()).address.toLowerCase() as Hex;
  const deps = (balances: Record<string, bigint>, clubs: Hex[] | null) => ({
    clubs: async () => clubs,
    balanceAt: async (_w: Hex, t: Hex, b: bigint | null) => balances[`${t}:${b}`] ?? 0n,
  });

  it("gives a pass holder their own numbers for kinds 2-5 on pass tokens they held at the notice block", async () => {
    const r = await briefingsFor(engine(), deps({ [`${NVDA}:500`]: 42_000_000n, [`${AAPL}:600`]: 300_000_000n }, [NVDA, AAPL]), limits, holder, [2, 3, 4, 5], NOW);
    expect(r.pass).toBe(true);
    expect(r.briefings.map((b) => [b.kind, b.symbol, b.tokens, b.unitsBefore, b.unitsAfter])).toEqual([
      [2, "AAPLc", "3.0000", "3.0000", "6.0000"],
      [3, "NVDAc", "0.4200", "0.4200", "0.4202"],
    ]);
    expect(r.briefings[0]?.effectiveAt).toBe(String(NOW + 86_400));
  });

  it("skips tokens not held at the notice block, kinds switched off and notices outside the lookback", async () => {
    const db = engine();
    const none = await briefingsFor(db, deps({ [`${AAPL}:600`]: 1n }, [NVDA]), limits, holder, [2, 3, 4, 5], NOW);
    expect(none.briefings).toEqual([]);
    const only2 = await briefingsFor(db, deps({ [`${NVDA}:500`]: 1n, [`${AAPL}:600`]: 1n }, [NVDA, AAPL]), limits, holder, [2], NOW);
    expect(only2.briefings.map((b) => b.kind)).toEqual([2]);
    const old = await briefingsFor(db, deps({ [`${NVDA}:100`]: 5n }, [NVDA]), limits, holder, [3], NOW);
    expect(old.briefings).toEqual([]);
    expect(await briefingsFor(db, deps({}, null), limits, holder, [3], NOW)).toEqual({ pass: false, briefings: [] });
  });
});

describe("inbox routes", () => {
  it("needs a session, serves briefings and saves settings within the configured kinds", async () => {
    const key = generatePrivateKey();
    const a = privateKeyToAccount(key).address.toLowerCase();
    const { app } = setup({ clubs: { [a]: [NVDA] }, balances: { [`${a}:${NVDA}:500`]: 42_000_000n } });
    expect((await app.inject({ url: "/api/inbox" })).statusCode).toBe(401);
    const s = await signIn(app, key);
    const inbox = (await app.inject({ url: "/api/inbox", headers: { cookie: s.cookie } })).json() as { pass: boolean; briefings: unknown[]; prefs: unknown };
    expect(inbox.pass).toBe(true);
    expect(inbox.briefings).toHaveLength(1);
    expect(inbox.prefs).toEqual({ lang: "en", kinds: [2, 3, 4, 5] });
    const put = (body: unknown) => app.inject({ method: "PUT", url: "/api/inbox/prefs", payload: body as object, headers: { cookie: s.cookie, origin: ORIGIN } });
    expect((await put({ lang: "de", kinds: [3] })).statusCode).toBe(400);
    expect((await put({ lang: "ms", kinds: [1] })).statusCode).toBe(400);
    expect((await put({ lang: "ms", kinds: [5, 2] })).json()).toEqual({ prefs: { lang: "ms", kinds: [2, 5] } });
    const after = (await app.inject({ url: "/api/inbox", headers: { cookie: s.cookie } })).json() as { briefings: unknown[] };
    expect(after.briefings).toHaveLength(0);
  });

  it("delete my data removes settings and every session for the wallet", async () => {
    const key = generatePrivateKey();
    const { app, sessions } = setup();
    const s = await signIn(app, key);
    const other = await signIn(app, key);
    await app.inject({ method: "PUT", url: "/api/inbox/prefs", payload: { lang: "ms", kinds: [3] }, headers: { cookie: s.cookie, origin: ORIGIN } });
    const addr = s.account.address as Hex;
    expect(sessions.rowsFor(addr)).toBe(3);
    const del = await app.inject({ method: "DELETE", url: "/api/inbox", headers: { cookie: s.cookie, origin: ORIGIN } });
    expect(del.json()).toEqual({ deleted: true });
    expect(String(del.headers["set-cookie"])).toMatch(/Max-Age=0/);
    expect(sessions.rowsFor(addr)).toBe(0);
    expect((await app.inject({ url: "/api/inbox", headers: { cookie: other.cookie } })).statusCode).toBe(401);
    expect((await app.inject({ method: "DELETE", url: "/api/inbox", headers: { cookie: s.cookie } })).statusCode).toBe(403);
  });
});
