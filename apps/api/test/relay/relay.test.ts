// Base Sepolia relay (SP4a), offline: a fake mirror contract state and a fake sender stand in for the chain, grants are
// signed by a throwaway attester key and checked with viem, sessions are real (SIWE signed by throwaway wallets).
// The same flows run against real mirror contracts on anvil in test-anvil/relay.anvil.test.ts.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import Fastify, { type FastifyInstance } from "fastify";
import { getAddress, keccak256, stringToBytes, verifyMessage, verifyTypedData } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";
import type { Hex } from "../../src/engine/types.js";
import { openDb } from "../../src/engine/db.js";
import { cookieValue, openSessionDb, Sessions } from "../../src/inbox/session.js";
import { inboxLimits } from "../../src/inbox/setup.js";
import { registerInboxRoutes } from "../../src/inbox/routes.js";
import type { RelayFunction } from "../../src/relay/chain.js";
import { canonical, followGrantTypedData, keyGrantSigner, passGrantTypedData, tokensHash } from "../../src/relay/grants.js";
import { registerRelayRoutes } from "../../src/relay/routes.js";
import { relay, type RelayLimits } from "../../src/relay/service.js";
import { openRelayDb, RelayStore } from "../../src/relay/store.js";

const ORIGIN = "https://pegang.example";
const NOW = 1_765_000_000;
const NVDA = "0xb200000000000000000000000000000000000001" as Hex;
const AAPL = "0xb200000000000000000000000000000000000002" as Hex;
const TSLA = "0xb200000000000000000000000000000000000003" as Hex;
const UNLISTED = "0xb2000000000000000000000000000000000000ff" as Hex;
const PASS = "0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C" as Hex;
const DOMAIN = { chainId: 84532, verifyingContract: PASS };
const ATTESTER_KEY = generatePrivateKey();
const ATTESTER = privateKeyToAccount(ATTESTER_KEY).address;
const sessionLimits = { ...inboxLimits(), nonce_ttl_s: 600, nonces_per_ip_per_minute: 50 };
const LIMITS: RelayLimits = {
  pass: { grant_ttl_s: 600, per_hari: 100, per_ip_hari: 100, max_tokens: 32 },
  follow: { grant_ttl_s: 600, per_hari: 100, per_ip_hari: 100, per_dompet_hari: 100 },
  receipt: { per_hari: 100, per_ip_hari: 100 },
};

interface Sent {
  fn: RelayFunction;
  args: readonly unknown[];
}

function setup(o: { limits?: Partial<{ [K in keyof RelayLimits]: Partial<RelayLimits[K]> }>; project?: Hex[]; balances?: Record<string, bigint>; sendFails?: boolean; slowSignS?: number } = {}) {
  const now = { s: NOW };
  const sent: Sent[] = [];
  const passes = new Map<string, Hex[]>();
  const follows = new Set<string>();
  const store = new RelayStore(openRelayDb(":memory:"));
  const limits: RelayLimits = {
    pass: { ...LIMITS.pass, ...o.limits?.pass },
    follow: { ...LIMITS.follow, ...o.limits?.follow },
    receipt: { ...LIMITS.receipt, ...o.limits?.receipt },
  };
  const key = keyGrantSigner(ATTESTER_KEY);
  const r = relay({
    store,
    mirror: {
      passOf: async (h) => (passes.has(h.toLowerCase()) ? BigInt([...passes.keys()].indexOf(h.toLowerCase()) + 1) : 0n),
      clubsOf: async (h) => passes.get(h.toLowerCase()) ?? [],
      isFollowing: async (f, t) => follows.has(`${f.toLowerCase()}:${t.toLowerCase()}`),
      listed: async (t) => t.toLowerCase() !== UNLISTED,
    },
    mainnet: {
      chainId: 8453,
      head: async () => 40_000_000n,
      balanceOf: async (w, t) => o.balances?.[`${w.toLowerCase()}:${t.toLowerCase()}`] ?? (t.toLowerCase() === TSLA ? 0n : 5n * 10n ** 17n),
    },
    sign: {
      pass: async (d, g) => {
        now.s += o.slowSignS ?? 0;
        return key.pass(d, g);
      },
      follow: key.follow,
    },
    send: async (fn, args, onSent) => {
      if (o.sendFails) throw new Error("revert");
      sent.push({ fn, args });
      const hash = `0x${String(sent.length).padStart(64, "0")}` as Hex;
      onSent(hash);
      const [who] = args as [Hex];
      const a = who.toLowerCase();
      if (fn === "mintFor" || fn === "joinFor") passes.set(a, [...(passes.get(a) ?? []), ...(args[1] as Hex[]).map((t) => t.toLowerCase() as Hex)]);
      if (fn === "followFor") {
        const k = `${a}:${(args[1] as Hex).toLowerCase()}`;
        if (args[2]) follows.add(k);
        else follows.delete(k);
      }
      return hash;
    },
    domain: DOMAIN,
    projectWallets: new Set((o.project ?? []).map((w) => w.toLowerCase())),
    limits,
    nowS: () => now.s,
  });
  const sessions = new Sessions(openSessionDb(":memory:"), { origin: ORIGIN, chainId: 8453, statement: "Sign in." }, sessionLimits, (a, m, s) => verifyMessage({ address: a, message: m, signature: s }), () => now.s);
  const app = Fastify();
  const db = openDb(":memory:");
  registerInboxRoutes(app, { db, sessions, limits: { ...sessionLimits, kinds: [3], lookback_days: 30, max_briefings: 5, units_dp: 4 }, origin: ORIGIN, ip: () => "203.0.113.9", nowS: () => now.s, briefing: { clubs: async () => null, balanceAt: async () => 0n } });
  registerRelayRoutes(app, {
    relay: r,
    store,
    sessions,
    cookie: sessionLimits.cookie,
    origin: ORIGIN,
    ip: (req) => String(req.headers["x-test-ip"] ?? "203.0.113.9"),
    eligible: async () => ({ block: "1", passId: null, clubs: [], tokens: [] }),
  });
  return { app, sent, store, now, passes, follows };
}

const post = (app: FastifyInstance, url: string, body: unknown, headers: Record<string, string> = {}) =>
  app.inject({ method: "POST", url, payload: body as object, headers: { origin: ORIGIN, ...headers } });

async function signIn(app: FastifyInstance, key = generatePrivateKey()) {
  const account = privateKeyToAccount(key);
  const n = await post(app, "/api/session/nonce", { address: account.address });
  const message = (n.json() as { message: string }).message;
  const signature = await account.signMessage({ message });
  const res = await post(app, "/api/session", { message, signature });
  const c = cookieValue(String(res.headers["set-cookie"] ?? "").split(";")[0], sessionLimits.cookie);
  return { address: account.address.toLowerCase() as Hex, message, signature, cookie: `${sessionLimits.cookie}=${c}` };
}

describe("grant typed data", () => {
  it("tokensHash is keccak256 of the left-padded addresses in call order", () => {
    const want = keccak256(`0x${NVDA.slice(2).padStart(64, "0")}${AAPL.slice(2).padStart(64, "0")}`);
    expect(tokensHash([NVDA, AAPL])).toBe(want);
    expect(tokensHash([AAPL, NVDA])).not.toBe(want);
  });
  it("canonical JSON sorts keys at every level and has no spaces", () => {
    expect(canonical({ b: 1, a: { d: [1, { z: true, y: null }], c: "x" } })).toBe('{"a":{"c":"x","d":[1,{"y":null,"z":true}]},"b":1}');
  });
});

describe("POST /v1/pass/sepolia", () => {
  it("mints through a grant the attester signed over the published consent document", async () => {
    const t = setup();
    const w = await signIn(t.app);
    const res = await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA, AAPL] }, { cookie: w.cookie });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { status: string; txid: Hex; consent: Hex; passId: string };
    expect(body.status).toBe("sent");
    expect(t.sent).toHaveLength(1);
    const call = t.sent[0] as Sent;
    expect(call.fn).toBe("mintFor");
    const [holder, tokens, block, hash, deadline, sig] = call.args as [Hex, Hex[], bigint, Hex, bigint, Hex];
    expect(holder).toBe(getAddress(w.address));
    expect(block).toBe(40_000_000n);
    expect(deadline).toBe(BigInt(NOW + LIMITS.pass.grant_ttl_s));
    expect(hash).toBe(body.consent);
    const ok = await verifyTypedData({ address: ATTESTER, ...passGrantTypedData(DOMAIN, { holder, tokens, mainnetBlock: block, consentHash: hash, deadline }), signature: sig });
    expect(ok).toBe(true);

    const doc = await t.app.inject({ method: "GET", url: `/pass/consent/${w.address}.json` });
    expect(doc.statusCode).toBe(200);
    expect(doc.headers["x-robots-tag"]).toBe("noindex");
    expect(keccak256(stringToBytes(doc.body))).toBe(hash);
    const parsed = JSON.parse(doc.body) as { holder: string; action: string; siwe: { message: string; signature: string }; mainnet: { block: string; balances: Record<string, string> } };
    expect(parsed).toMatchObject({ holder: w.address, action: "mint", siwe: { message: w.message, signature: w.signature }, mainnet: { block: "40000000" } });
    expect(Object.keys(parsed.mainnet.balances)).toEqual([NVDA, AAPL]);
    expect((await t.app.inject({ method: "GET", url: `/api/consent/${hash}.json` })).body).toBe(doc.body);
    expect(t.store.jobs()).toEqual([expect.objectContaining({ kind: "mint", status: "sent", txid: body.txid })]);
  });

  it("refuses project wallets before any read or send", async () => {
    const key = generatePrivateKey();
    const t = setup({ project: [privateKeyToAccount(key).address] });
    const w = await signIn(t.app, key);
    const res = await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA] }, { cookie: w.cookie });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "project_wallet" });
    expect(t.sent).toHaveLength(0);
    expect(t.store.jobs()).toHaveLength(0);
  });

  it("refuses a token without a Base mainnet balance and an unlisted token", async () => {
    const t = setup();
    const w = await signIn(t.app);
    const none = await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA, TSLA] }, { cookie: w.cookie });
    expect(none.statusCode).toBe(403);
    expect(none.json()).toEqual({ error: "no_balance", token: TSLA });
    const unlisted = await post(t.app, "/v1/pass/sepolia", { tokens: [UNLISTED] }, { cookie: w.cookie });
    expect(unlisted.statusCode).toBe(400);
    expect(unlisted.json()).toMatchObject({ error: "not_listed" });
    expect(t.sent).toHaveLength(0);
  });

  it("needs a session and the site's own origin, and checks the body", async () => {
    const t = setup();
    expect((await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA] })).statusCode).toBe(401);
    const w = await signIn(t.app);
    expect((await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA] }, { cookie: w.cookie, origin: "https://evil.example" })).statusCode).toBe(403);
    expect((await post(t.app, "/v1/pass/sepolia", { tokens: [] }, { cookie: w.cookie })).statusCode).toBe(400);
    expect((await post(t.app, "/v1/pass/sepolia", { tokens: ["nope"] }, { cookie: w.cookie })).statusCode).toBe(400);
    expect(t.sent).toHaveLength(0);
  });

  it("is idempotent: the same request sends nothing, a new token is a joinFor for that token only", async () => {
    const t = setup();
    const w = await signIn(t.app);
    const first = (await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA] }, { cookie: w.cookie })).json() as { txid: Hex };
    const again = await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA] }, { cookie: w.cookie });
    expect(again.json()).toMatchObject({ status: "existing", txid: first.txid, passId: "1" });
    expect(t.sent).toHaveLength(1);
    const more = await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA, AAPL] }, { cookie: w.cookie });
    expect(more.json()).toMatchObject({ status: "sent" });
    expect(t.sent.map((s) => s.fn)).toEqual(["mintFor", "joinFor"]);
    expect((t.sent[1] as Sent).args[1]).toEqual([getAddress(AAPL)]);
  });

  it("holds the day limits: all wallets together, then per IP", async () => {
    const t = setup({ limits: { pass: { per_hari: 2, per_ip_hari: 1 } } });
    const a = await signIn(t.app);
    const b = await signIn(t.app);
    const c = await signIn(t.app);
    expect((await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA] }, { cookie: a.cookie })).statusCode).toBe(200);
    const sameIp = await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA] }, { cookie: b.cookie });
    expect(sameIp.statusCode).toBe(429);
    expect(sameIp.headers["retry-after"]).toBeDefined();
    expect((await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA] }, { cookie: b.cookie, "x-test-ip": "198.51.100.2" })).statusCode).toBe(200);
    expect((await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA] }, { cookie: c.cookie, "x-test-ip": "198.51.100.3" })).statusCode).toBe(429);
    t.now.s += 86_400;
    expect((await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA] }, { cookie: c.cookie, "x-test-ip": "198.51.100.3" })).statusCode).toBe(200);
    expect(t.sent).toHaveLength(3);
  });

  it("never sends a grant that expired before it could be sent", async () => {
    const t = setup({ slowSignS: LIMITS.pass.grant_ttl_s });
    const w = await signIn(t.app);
    const res = await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA] }, { cookie: w.cookie });
    expect(res.statusCode).toBe(503);
    expect(t.sent).toHaveLength(0);
    expect(t.store.jobs()).toEqual([expect.objectContaining({ kind: "mint", status: "failed", txid: null })]);
  });

  it("records a failed send as failed, and it does not count against the day limit", async () => {
    const t = setup({ sendFails: true, limits: { pass: { per_hari: 1 } } });
    const w = await signIn(t.app);
    expect((await post(t.app, "/v1/pass/sepolia", { tokens: [NVDA] }, { cookie: w.cookie })).statusCode).toBe(503);
    expect(t.store.countDay("pass", NOW)).toBe(0);
    expect(t.store.jobs()[0]?.status).toBe("failed");
  });
});

describe("POST /v1/follow/sepolia", () => {
  it("follows any listed token without a balance check, through a signed FollowGrant", async () => {
    const t = setup();
    const w = await signIn(t.app);
    const res = await post(t.app, "/v1/follow/sepolia", { token: TSLA }, { cookie: w.cookie });
    expect(res.statusCode).toBe(200);
    const call = t.sent[0] as Sent;
    expect(call.fn).toBe("followFor");
    const [follower, token, on, hash, deadline, sig] = call.args as [Hex, Hex, boolean, Hex, bigint, Hex];
    expect([follower, token, on]).toEqual([getAddress(w.address), getAddress(TSLA), true]);
    expect(await verifyTypedData({ address: ATTESTER, ...followGrantTypedData(DOMAIN, { follower, token, on, consentHash: hash, deadline }), signature: sig })).toBe(true);
    const doc = await t.app.inject({ method: "GET", url: `/follow/consent/${w.address}-${TSLA}.json` });
    expect(keccak256(stringToBytes(doc.body))).toBe(hash);
    expect(JSON.parse(doc.body)).toMatchObject({ kind: "pegang-follow-consent", follower: w.address, token: TSLA, on: true });
  });

  it("is idempotent: following twice sends one transaction; unfollow sends one more", async () => {
    const t = setup();
    const w = await signIn(t.app);
    const first = (await post(t.app, "/v1/follow/sepolia", { token: NVDA }, { cookie: w.cookie })).json() as { txid: Hex };
    expect((await post(t.app, "/v1/follow/sepolia", { token: NVDA }, { cookie: w.cookie })).json()).toMatchObject({ status: "existing", txid: first.txid });
    expect(t.sent).toHaveLength(1);
    expect((await post(t.app, "/v1/follow/sepolia", { token: NVDA, on: false }, { cookie: w.cookie })).json()).toMatchObject({ status: "sent" });
    expect((await post(t.app, "/v1/follow/sepolia", { token: NVDA, on: false }, { cookie: w.cookie })).json()).toMatchObject({ status: "existing" });
    expect(t.sent.map((s) => s.args[2])).toEqual([true, false]);
  });

  it("refuses project wallets and unlisted tokens", async () => {
    const key = generatePrivateKey();
    const t = setup({ project: [privateKeyToAccount(key).address] });
    const p = await signIn(t.app, key);
    expect((await post(t.app, "/v1/follow/sepolia", { token: NVDA }, { cookie: p.cookie })).json()).toEqual({ error: "project_wallet" });
    const w = await signIn(t.app);
    expect((await post(t.app, "/v1/follow/sepolia", { token: UNLISTED }, { cookie: w.cookie })).statusCode).toBe(400);
    expect((await post(t.app, "/v1/follow/sepolia", { token: NVDA, on: "yes" }, { cookie: w.cookie })).statusCode).toBe(400);
    expect(t.sent).toHaveLength(0);
  });

  it("holds the per-wallet day limit", async () => {
    const t = setup({ limits: { follow: { per_dompet_hari: 2 } } });
    const w = await signIn(t.app);
    for (const tok of [NVDA, AAPL]) expect((await post(t.app, "/v1/follow/sepolia", { token: tok }, { cookie: w.cookie })).statusCode).toBe(200);
    expect((await post(t.app, "/v1/follow/sepolia", { token: TSLA }, { cookie: w.cookie })).statusCode).toBe(429);
    const other = await signIn(t.app);
    expect((await post(t.app, "/v1/follow/sepolia", { token: TSLA }, { cookie: other.cookie, "x-test-ip": "198.51.100.4" })).statusCode).toBe(200);
  });
});

describe("session proof", () => {
  it("keeps the signed message and signature with the session", async () => {
    const t = setup();
    const w = await signIn(t.app);
    const res = await post(t.app, "/v1/follow/sepolia", { token: NVDA }, { cookie: w.cookie });
    const doc = JSON.parse((await t.app.inject({ method: "GET", url: `/api/consent/${(res.json() as { consent: Hex }).consent}.json` })).body) as { siwe: unknown };
    expect(doc.siwe).toEqual({ message: w.message, signature: w.signature });
  });

  it("adds the proof columns to a sessions.db made before the relay and keeps its rows", () => {
    const dir = mkdtempSync(join(tmpdir(), "pegang-sessions-"));
    try {
      const file = join(dir, "sessions.db");
      const old = new Database(file);
      old.exec("CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, address TEXT NOT NULL, expires_at INTEGER NOT NULL); INSERT INTO sessions VALUES ('h', '0xabc', 9999999999);");
      old.close();
      const db = openSessionDb(file);
      const cols = (db.prepare("PRAGMA table_info(sessions)").all() as { name: string }[]).map((c) => c.name);
      expect(cols).toEqual(expect.arrayContaining(["message", "signature"]));
      expect((db.prepare("SELECT COUNT(*) AS n FROM sessions").get() as { n: number }).n).toBe(1);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
