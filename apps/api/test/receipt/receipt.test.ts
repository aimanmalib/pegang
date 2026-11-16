// Dividend receipts (PRD 4.3.2, 4.7, K5), offline: the shared EIP-712 vector that the Foundry suite collects on
// PegangPass, voucher selection over an in-memory engine database, and the POST /v1/receipt route with a real session.
import { readFileSync } from "node:fs";
import Fastify from "fastify";
import { hashTypedData, keccak256, recoverTypedDataAddress, toBytes, verifyMessage, verifyTypedData } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";
import { insertChanges, openDb } from "../../src/engine/db.js";
import type { Hex, MultiplierChange } from "../../src/engine/types.js";
import { registerInboxRoutes } from "../../src/inbox/routes.js";
import { cookieValue, openSessionDb, Sessions } from "../../src/inbox/session.js";
import { inboxLimits } from "../../src/inbox/setup.js";
import { registerReceiptRoutes } from "../../src/receipt/routes.js";
import { receiptLimits } from "../../src/receipt/setup.js";
import { keySigner, receiptTypedData, shareDeltaE18 } from "../../src/receipt/voucher.js";
import { vouchersFor, type ReceiptDeps } from "../../src/receipt/vouchers.js";

interface VectorFile {
  keyLabel: string;
  attester: Hex;
  chainId: number;
  pass: Hex;
  holder: Hex;
  token: Hex;
  updateBlock: string;
  raw: string;
  before: string;
  after: string;
  shareDeltaE18: string;
  deadline: string;
  digest: Hex;
  signature: Hex;
}
const V = JSON.parse(readFileSync(new URL("../../../../contracts/test/fixtures/receipt-vector.json", import.meta.url), "utf8")) as VectorFile;
const vectorKey = keccak256(toBytes(V.keyLabel));
const vectorDomain = { chainId: V.chainId, verifyingContract: V.pass as Hex };
const vectorMessage = { holder: V.holder as Hex, token: V.token as Hex, updateBlock: BigInt(V.updateBlock), shareDeltaE18: BigInt(V.shareDeltaE18), deadline: BigInt(V.deadline) };

describe("shared EIP-712 vector (contracts/test/PegangPassReceiptVector.t.sol)", () => {
  it("signs the vector to the same digest and signature the contract accepts", async () => {
    expect(privateKeyToAccount(vectorKey).address).toBe(V.attester);
    expect(shareDeltaE18(BigInt(V.raw), BigInt(V.before), BigInt(V.after))).toBe(BigInt(V.shareDeltaE18));
    expect(hashTypedData(receiptTypedData(vectorDomain, vectorMessage))).toBe(V.digest);
    expect(await keySigner(vectorKey)(vectorDomain, vectorMessage)).toBe(V.signature);
  });

  it("the signature does not recover to the attester for another chain, contract, holder or amount", async () => {
    const sig = V.signature as Hex;
    const other = [
      receiptTypedData({ ...vectorDomain, chainId: 1 }, vectorMessage),
      receiptTypedData({ ...vectorDomain, verifyingContract: "0x7e57000000000000000000000000000000000009" }, vectorMessage),
      receiptTypedData(vectorDomain, { ...vectorMessage, holder: "0x7e57000000000000000000000000000000000004" }),
      receiptTypedData(vectorDomain, { ...vectorMessage, shareDeltaE18: vectorMessage.shareDeltaE18 + 1n }),
    ];
    for (const t of other) expect(await recoverTypedDataAddress({ ...t, signature: sig })).not.toBe(V.attester);
  });

  it("rounds the share delta down and never signs a negative delta", () => {
    expect(shareDeltaE18(1n, 10n ** 18n, 10n ** 18n + 3n)).toBe(0n);
    expect(shareDeltaE18(5n * 10n ** 8n, 2n * 10n ** 18n, 10n ** 18n)).toBe(0n);
  });
});

const NOW = 1_763_300_000;
const WAD = 10n ** 18n;
const NVDA = "0xb200000000000000000000000000000000000001" as Hex;
const AAPL = "0xb200000000000000000000000000000000000002" as Hex;
const TSLA = "0xb200000000000000000000000000000000000003" as Hex;
const DOMAIN = { chainId: 8453, verifyingContract: "0x7e57000000000000000000000000000000000001" as Hex };
const attesterKey = generatePrivateKey();
const attester = privateKeyToAccount(attesterKey).address;
const limits = { ...receiptLimits(), deadline_s: 86_400, per_ip_per_minute: 3, max_receipts: 50 };

const change = (token: Hex, block: bigint, after: bigint, kind: MultiplierChange["kind"]): MultiplierChange => ({ token, block, timestamp: NOW - Number(1000n - block), before: WAD, after, kind, logVerified: true });

function engine() {
  const db = openDb(":memory:");
  insertChanges(db, [
    change(NVDA, 500n, (WAD * 10005n) / 10000n, "distribution"),
    change(NVDA, 700n, (WAD * 10010n) / 10000n, "distribution"),
    change(NVDA, 800n, 2n * WAD, "ratio"),
    change(AAPL, 600n, (WAD * 10020n) / 10000n, "distribution"),
    change(TSLA, 650n, (WAD * 10020n) / 10000n, "distribution"),
  ]);
  return db;
}

function deps(o: { clubs?: Record<string, Hex[]>; balances?: Record<string, bigint>; collected?: Set<string> } = {}): ReceiptDeps {
  return {
    clubs: async (a) => o.clubs?.[a.toLowerCase()] ?? null,
    balanceAt: async (w, t, b) => o.balances?.[`${w.toLowerCase()}:${t}:${b}`] ?? 0n,
    collected: async (h, t, b) => o.collected?.has(`${h.toLowerCase()}:${t}:${b}`) ?? false,
    symbol: (t) => ({ [NVDA]: "NVDAc", [AAPL]: "AAPLc", [TSLA]: "TSLAc" })[t] ?? t,
    sign: keySigner(attesterKey),
    domain: DOMAIN,
  };
}

describe("vouchersFor", () => {
  const wallet = privateKeyToAccount(generatePrivateKey()).address;
  const w = wallet.toLowerCase();

  it("signs one voucher per distribution held at block_i - 1 on a pass token, never ratio changes", async () => {
    const d = deps({ clubs: { [w]: [NVDA, AAPL] }, balances: { [`${w}:${NVDA}:499`]: 42_000_000n, [`${w}:${NVDA}:799`]: 9n * 10n ** 8n, [`${w}:${AAPL}:599`]: 0n, [`${w}:${TSLA}:649`]: 10n ** 8n } });
    const r = await vouchersFor(engine(), d, limits, wallet, NOW);
    expect(r.pass).toBe(true);
    expect(r.receipts.map((v) => [v.symbol, v.updateBlock])).toEqual([["NVDAc", "500"]]);
    const v = r.receipts[0]!;
    // PRD 4.6.3 example: 0.42 tokens x (1.0005 - 1) = 0.00021 share-equivalent units.
    expect(v.shareDeltaE18).toBe((21n * 10n ** 13n).toString());
    expect(v.deadline).toBe(String(NOW + 86_400));
    const message = { holder: wallet, token: NVDA, updateBlock: 500n, shareDeltaE18: BigInt(v.shareDeltaE18), deadline: BigInt(v.deadline!) };
    expect(await verifyTypedData({ address: attester, ...receiptTypedData(DOMAIN, message), signature: v.signature! })).toBe(true);
  });

  it("reports collected receipts without signing them again, filters by token, and caps the list", async () => {
    const balances = { [`${w}:${NVDA}:499`]: 10n ** 8n, [`${w}:${NVDA}:699`]: 10n ** 8n, [`${w}:${AAPL}:599`]: 10n ** 8n };
    const d = deps({ clubs: { [w]: [NVDA, AAPL] }, balances, collected: new Set([`${w}:${NVDA}:700`]) });
    const all = await vouchersFor(engine(), d, limits, wallet, NOW);
    expect(all.receipts.map((v) => [v.updateBlock, v.collected, Boolean(v.signature)])).toEqual([["700", true, false], ["600", false, true], ["500", false, true]]);
    expect((await vouchersFor(engine(), d, limits, wallet, NOW, AAPL)).receipts.map((v) => v.symbol)).toEqual(["AAPLc"]);
    expect((await vouchersFor(engine(), d, { ...limits, max_receipts: 1 }, wallet, NOW)).receipts).toHaveLength(1);
  });

  it("answers no pass for a wallet without a Holder Pass", async () => {
    expect(await vouchersFor(engine(), deps(), limits, wallet, NOW)).toEqual({ pass: false, receipts: [] });
  });
});

describe("POST /v1/receipt", () => {
  const ORIGIN = "https://pegang.example";
  const inbox = { ...inboxLimits(), nonces_per_ip_per_minute: 50 };

  function setup(d: ReceiptDeps) {
    const sessionDb = openSessionDb(":memory:");
    const verify = (address: Hex, message: string, signature: Hex) => verifyMessage({ address, message, signature });
    const sessions = new Sessions(sessionDb, { origin: ORIGIN, chainId: 8453, statement: "Sign in." }, inbox, verify, () => NOW);
    const app = Fastify();
    const db = engine();
    const common = { db, sessions, origin: ORIGIN, ip: () => "203.0.113.9", nowS: () => NOW };
    registerInboxRoutes(app, { ...common, limits: inbox, briefing: { clubs: async () => null, balanceAt: async () => 0n } });
    registerReceiptRoutes(app, { ...common, cookie: inbox.cookie, receipt: d, limits });
    return app;
  }

  async function signIn(app: ReturnType<typeof setup>, key: Hex) {
    const account = privateKeyToAccount(key);
    const n = await app.inject({ method: "POST", url: "/api/session/nonce", payload: { address: account.address }, headers: { origin: ORIGIN } });
    const message = (n.json() as { message: string }).message;
    const res = await app.inject({ method: "POST", url: "/api/session", payload: { message, signature: await account.signMessage({ message }) }, headers: { origin: ORIGIN } });
    return `${inbox.cookie}=${cookieValue(String(res.headers["set-cookie"]).split(";")[0], inbox.cookie)}`;
  }

  const ask = (app: ReturnType<typeof setup>, headers: Record<string, string>, payload: object = {}) =>
    app.inject({ method: "POST", url: "/v1/receipt", payload, headers: { origin: ORIGIN, ...headers } });

  it("returns signed vouchers to a signed-in pass holder only", async () => {
    const key = generatePrivateKey();
    const w = privateKeyToAccount(key).address.toLowerCase();
    const app = setup(deps({ clubs: { [w]: [NVDA] }, balances: { [`${w}:${NVDA}:499`]: 10n ** 8n } }));
    expect((await ask(app, {})).statusCode).toBe(401);
    const cookie = await signIn(app, key);
    const res = await ask(app, { cookie });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = res.json() as { address: string; domain: typeof DOMAIN; receipts: Array<{ updateBlock: string; signature: Hex }> };
    expect(body.address.toLowerCase()).toBe(w);
    expect(body.domain).toEqual(DOMAIN);
    expect(body.receipts.map((r) => r.updateBlock)).toEqual(["500"]);
    expect((await ask(app, { cookie, origin: "https://evil.example" })).statusCode).toBe(403);
    expect((await ask(app, { cookie }, { token: "nope" })).statusCode).toBe(400);
  });

  it("refuses a signed-in wallet without a pass and limits requests per IP", async () => {
    const key = generatePrivateKey();
    const app = setup(deps());
    const cookie = await signIn(app, key);
    const codes = [];
    for (let i = 0; i < 4; i += 1) codes.push((await ask(app, { cookie })).statusCode);
    expect(codes).toEqual([403, 403, 403, 429]);
  });
});

describe("attesterSigner", () => {
  it("accepts only a key that belongs to the configured attester address", async () => {
    const { attesterSigner } = await import("../../src/receipt/attester.js");
    const key = generatePrivateKey();
    const address = privateKeyToAccount(key).address;
    expect(attesterSigner(undefined, address)).toBeNull();
    expect(attesterSigner("0x1234", address)).toBeNull();
    expect(attesterSigner(generatePrivateKey(), address)).toBeNull();
    expect(attesterSigner(key, address)).not.toBeNull();
  });
});
