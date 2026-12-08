// The Base Sepolia relay against the real mirror contracts on anvil (scripts/anvil-local.sh with PEGANG_MIRROR=1): mock
// B20 balances stand in for Base mainnet, anvil's unlocked attester signs and sends. Checks what only a chain can: the
// contract accepts the grant, the calldata ends with the builder-code suffix, state is idempotent, receipts are recorded.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { createPublicClient, createWalletClient, http, parseAbi, keccak256, stringToBytes } from "viem";
import { beforeAll, describe, expect, it } from "vitest";
import { insertChanges, openDb } from "../src/engine/db.js";
import { WAD } from "../src/engine/position.js";
import type { Hex } from "../src/engine/types.js";
import { registerInboxRoutes } from "../src/inbox/routes.js";
import { cookieValue, openSessionDb, Sessions } from "../src/inbox/session.js";
import { chainVerifier, inboxLimits } from "../src/inbox/setup.js";
import { localChain } from "../src/pass/local.js";
import { builderSuffix } from "../src/pass/view.js";
import { loadConfig } from "../src/config.js";
import { localRelay } from "../src/relay/local.js";
import { registerRelayRoutes } from "../src/relay/routes.js";
import { relayRoutes } from "../src/relay/setup.js";
import { openIndexDb, SepoliaIndex } from "../src/sepolia/index-store.js";
import { sepoliaStats, syncIndex } from "../src/sepolia/stats.js";

const ORIGIN = "http://127.0.0.1:4321";
const RPC = process.env.PEGANG_ANVIL_RPC as string;
const PASS_ABI = parseAbi([
  "function passOf(address) view returns (uint256)",
  "function clubsOf(address) view returns (address[])",
  "function isFollowing(address, address) view returns (bool)",
  "function followerCount(address) view returns (uint256)",
  "function collected(address, address, uint256) view returns (bool)",
  "function mirror() view returns (bool)",
]);
const client = createPublicClient({ transport: http(RPC) });
const wallet = createWalletClient({ transport: http(RPC) });
const SUFFIX = builderSuffix(loadConfig<{ builderCode: { code: string } }>("mainnet").builderCode.code);
const sessionLimits = { ...inboxLimits(), nonces_per_ip_per_minute: 100 };

let app: FastifyInstance;
let pass: Hex;
let agentAddr: Hex;
let tokens: Hex[];
let holder: Hex;
let empty: Hex;
let deployer: Hex;
let distBlock: bigint;
let jobs: () => { kind: string; status: string; txid: string | null }[];

async function signIn(address: Hex) {
  const n = await app.inject({ method: "POST", url: "/api/session/nonce", payload: { address }, headers: { origin: ORIGIN } });
  const message = (n.json() as { message: string }).message;
  const signature = await wallet.signMessage({ account: address, message });
  const res = await app.inject({ method: "POST", url: "/api/session", payload: { message, signature }, headers: { origin: ORIGIN } });
  expect(res.statusCode).toBe(200);
  return `${sessionLimits.cookie}=${cookieValue(String(res.headers["set-cookie"]).split(";")[0], sessionLimits.cookie)}`;
}

const post = (url: string, body: unknown, cookie: string) => app.inject({ method: "POST", url, payload: body as object, headers: { origin: ORIGIN, cookie } });
const read = <T>(functionName: string, args: unknown[]) => client.readContract({ address: pass, abi: PASS_ABI, functionName, args } as never) as Promise<T>;
const input = async (txid: Hex) => (await client.getTransaction({ hash: txid })).input;

beforeAll(async () => {
  if (!RPC || !process.env.PEGANG_ANVIL_JSON) throw new Error("run through scripts/anvil-local.sh with PEGANG_MIRROR=1");
  const local = await localChain();
  if (!local) throw new Error("no local chain");
  pass = local.contracts.pass;
  agentAddr = local.contracts.agent;
  expect(await read<boolean>("mirror", [])).toBe(true);
  tokens = local.candidates.map((c) => c.address);
  const accounts = (await wallet.getAddresses()) as Hex[];
  [deployer, holder, empty] = accounts.map((a) => a.toLowerCase() as Hex) as [Hex, Hex, Hex];
  const db = openDb(":memory:");
  const parts = await localRelay(db, local, { projectWallets: [deployer] });
  jobs = () => parts.store.jobs();
  // One distribution per mock token at the current block: the holder held at block - 1, so each is a receipt voucher.
  const block = await client.getBlockNumber();
  distBlock = block;
  insertChanges(db, tokens.map((t) => ({ token: t, block, timestamp: Math.floor(Date.now() / 1000), before: WAD, after: (WAD * 10005n) / 10000n, kind: "distribution" as const, logVerified: true })));
  const sessions = new Sessions(openSessionDb(":memory:"), { origin: ORIGIN, chainId: local.contracts.chainId, statement: "Sign in." }, sessionLimits, chainVerifier(client));
  app = Fastify();
  registerInboxRoutes(app, { db, sessions, limits: { ...sessionLimits, kinds: [3], lookback_days: 30, max_briefings: 5, units_dp: 4 }, origin: ORIGIN, ip: () => "127.0.0.1", briefing: { clubs: async () => null, balanceAt: async () => 0n } });
  registerRelayRoutes(app, relayRoutes(parts, { sessions, cookie: sessionLimits.cookie, origin: ORIGIN, ip: () => "127.0.0.1" }));
});

describe("relay on anvil (mirror contracts)", () => {
  it("lists the held tokens for /pass from the balances, with no pass yet", async () => {
    const e = (await app.inject({ method: "GET", url: `/api/pass/sepolia/eligible/${holder}` })).json() as { passId: string | null; tokens: { address: string }[] };
    expect(e.passId).toBeNull();
    expect(e.tokens.map((t) => t.address)).toEqual(tokens);
    const none = (await app.inject({ method: "GET", url: `/api/pass/sepolia/eligible/${empty}` })).json() as { tokens: unknown[] };
    expect(none.tokens).toEqual([]);
  });

  it("mints the pass with one transaction from the relayer, calldata ending with the builder-code suffix", async () => {
    const cookie = await signIn(holder);
    const res = await post("/v1/pass/sepolia", { tokens: tokens.slice(0, 2) }, cookie);
    expect(res.statusCode).toBe(200);
    const body = res.json() as { status: string; txid: Hex; consent: Hex; passId: string };
    expect(body.status).toBe("sent");
    expect(body.passId).toBe("1");
    expect(await read<bigint>("passOf", [holder])).toBe(1n);
    expect((await input(body.txid)).toLowerCase().endsWith(SUFFIX.slice(2).toLowerCase())).toBe(true);
    const doc = await app.inject({ method: "GET", url: `/pass/consent/${holder}.json` });
    expect(keccak256(stringToBytes(doc.body))).toBe(body.consent);
    const logs = await client.getContractEvents({ address: pass, abi: parseAbi(["event PassIssued(address indexed holder, uint256 indexed tokenId, uint256 mainnetBlock, bytes32 consentHash)"]), fromBlock: 0n });
    expect(logs.map((l) => l.args.consentHash)).toEqual([body.consent]);

    const again = await post("/v1/pass/sepolia", { tokens: tokens.slice(0, 2) }, cookie);
    expect(again.json()).toMatchObject({ status: "existing", txid: body.txid });
    const more = await post("/v1/pass/sepolia", { tokens }, cookie);
    expect(more.json()).toMatchObject({ status: "sent" });
    expect((await read<Hex[]>("clubsOf", [holder])).map((t) => t.toLowerCase())).toEqual(tokens.map((t) => t.toLowerCase()));
    expect(jobs().filter((j) => j.status === "sent").map((j) => j.kind)).toEqual(["mint", "join"]);
  });

  it("refuses a wallet without balances and a project wallet, sending nothing", async () => {
    const before = jobs().length;
    expect((await post("/v1/pass/sepolia", { tokens: [tokens[0]] }, await signIn(empty))).json()).toMatchObject({ error: "no_balance" });
    expect((await post("/v1/pass/sepolia", { tokens: [tokens[0]] }, await signIn(deployer))).json()).toEqual({ error: "project_wallet" });
    expect((await post("/v1/follow/sepolia", { token: tokens[0] }, await signIn(deployer))).json()).toEqual({ error: "project_wallet" });
    expect(await read<bigint>("passOf", [empty])).toBe(0n);
    expect(jobs().length).toBe(before);
  });

  it("follows without a balance, idempotently, and unfollows", async () => {
    const cookie = await signIn(empty);
    const t = tokens[2] as Hex;
    const f = (await post("/v1/follow/sepolia", { token: t }, cookie)).json() as { status: string; txid: Hex };
    expect(f.status).toBe("sent");
    expect((await input(f.txid)).toLowerCase().endsWith(SUFFIX.slice(2).toLowerCase())).toBe(true);
    expect(await read<boolean>("isFollowing", [empty, t])).toBe(true);
    expect((await post("/v1/follow/sepolia", { token: t }, cookie)).json()).toMatchObject({ status: "existing", txid: f.txid });
    expect(await read<bigint>("followerCount", [t])).toBe(1n);
    expect((await post("/v1/follow/sepolia", { token: t, on: false }, cookie)).json()).toMatchObject({ status: "sent" });
    expect(await read<boolean>("isFollowing", [empty, t])).toBe(false);
    expect(await read<bigint>("followerCount", [t])).toBe(0n);
  });

  it("records a dividend receipt through collectFor, once", async () => {
    const cookie = await signIn(holder);
    const t = tokens[0] as Hex;
    const list = await post("/v1/receipt/sepolia", { token: t, updateBlock: "0" }, cookie);
    expect(list.statusCode).toBe(404);
    const startBlock = distBlock;
    const r = await post("/v1/receipt/sepolia", { token: t, updateBlock: startBlock.toString() }, cookie);
    expect(r.statusCode).toBe(200);
    const body = r.json() as { status: string; txid: Hex };
    expect(body.status).toBe("sent");
    expect((await input(body.txid)).toLowerCase().endsWith(SUFFIX.slice(2).toLowerCase())).toBe(true);
    expect(await read<boolean>("collected", [holder, t, startBlock])).toBe(true);
    expect((await post("/v1/receipt/sepolia", { token: t, updateBlock: startBlock.toString() }, cookie)).json()).toMatchObject({ status: "existing" });
  });

  it("counts the same users and notices on /stats (API index) as the read-only audit script, on the same chain", async () => {
    // One follow that stays on, so the count has a holder and a follower.
    const cookie = await signIn(empty);
    expect((await post("/v1/follow/sepolia", { token: tokens[1] as Hex }, cookie)).json()).toMatchObject({ status: "sent" });
    const idx = new SepoliaIndex(openIndexDb(":memory:"), `${agentAddr}:${pass}`, [deployer]);
    const d = { chainId: 31337, explorer: "https://x.test", explorers: {}, agent: agentAddr, pass, deployBlock: 0, projectWallets: [{ role: "deployer", chainId: 31337, address: deployer }] };
    let done = false;
    for (let i = 0; i < 100 && !done; i++) done = await syncIndex(client, idx, d, { page: 50n, maxPages: 20, confirm: 0n });
    expect(done).toBe(true);
    const api = sepoliaStats(idx, d, done);
    const script = fileURLToPath(new URL("../../../scripts/chain/audit-sepolia.mjs", import.meta.url));
    const audit = JSON.parse(
      execFileSync(process.execPath, [script, "--json", "--rpc", RPC, "--agent", agentAddr, "--pass", pass, "--from-block", "0", "--page", "50", "--project", deployer], { encoding: "utf8" }),
    ) as Record<string, number>;
    expect(api.distinctUsers).toBe(2);
    expect(api.projectHits).toBe(0);
    for (const k of ["distinctUsers", "passes", "holders", "followers", "uniqueUri", "uniqueHash", "projectHits"] as const) expect([k, api[k]]).toEqual([k, audit[k]]);
    expect(api.agentNotices).toBe(audit.notices);
  });
});
