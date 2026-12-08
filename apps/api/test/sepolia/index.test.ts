// Base Sepolia index (SP5): SQL counts agree with the audit script's summarize() on the same events (two independent
// sources), the sync step pages within the RPC's log range and resumes from its cursor, and a new deployment resets.
import { describe, expect, it } from "vitest";
import { openIndexDb, SepoliaIndex, type IndexedEvent } from "../../src/sepolia/index-store.js";
import { sepoliaStats, syncIndex } from "../../src/sepolia/stats.js";
// @ts-expect-error plain ESM script without types
import { summarize } from "../../../../scripts/chain/audit-sepolia.mjs";

const W = (n: number) => `0x${n.toString(16).padStart(40, "0")}`;
const T = (n: number) => `0x${(0xa0 + n).toString(16).padStart(40, "0")}`;
const PROJECT = [W(9), W(10)];

/** Deterministic pseudo-random events (LCG): passes, follows, unfollows by wallets 1..10 over 3 tokens, and notices. */
function events(seed: number, n: number): IndexedEvent[] {
  let x = seed;
  const r = (m: number) => ((x = (x * 1103515245 + 12345) % 2 ** 31), x % m);
  const out: IndexedEvent[] = [];
  for (let i = 0; i < n; i++) {
    const block = BigInt(100 + Math.floor(i / 3));
    const k = r(4);
    const base = { block, logIndex: i % 3, uri: null, hash: null };
    if (k === 0) out.push({ ...base, kind: "notice", wallet: null, token: null, uri: `u/${r(5)}`, hash: `0x${r(4)}` });
    else if (k === 1) out.push({ ...base, kind: "pass", wallet: W(1 + r(10)), token: null });
    else out.push({ ...base, kind: k === 2 ? "follow" : "unfollow", wallet: W(1 + r(10)), token: T(r(3)) });
  }
  return out;
}

function asScriptInput(ev: IndexedEvent[]) {
  return {
    notices: ev.filter((e) => e.kind === "notice").map((e) => ({ dataHash: e.hash, uri: e.uri })),
    passes: ev.filter((e) => e.kind === "pass").map((e) => ({ holder: e.wallet })),
    follows: ev
      .filter((e) => e.kind === "follow" || e.kind === "unfollow")
      .map((e) => ({ eventName: e.kind === "follow" ? "Followed" : "Unfollowed", follower: e.wallet, token: e.token, blockNumber: e.block, logIndex: e.logIndex })),
  };
}

describe("SepoliaIndex counts", () => {
  it("agree with audit-sepolia.mjs summarize() over many event sets, project wallets excluded", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const ev = events(seed, 60);
      const idx = new SepoliaIndex(openIndexDb(":memory:"), "a:p", PROJECT.map((w) => w.toUpperCase().replace("0X", "0x")));
      // Stored over two pages, in reverse order inside each: order of storage must not matter.
      idx.addPage(ev.slice(0, 30).reverse(), 109n);
      idx.addPage(ev.slice(30).reverse(), 200n);
      expect(idx.counts()).toEqual(summarize(asScriptInput(ev), PROJECT));
    }
  });

  it("follow then unfollow in the same block is decided by log index", () => {
    const idx = new SepoliaIndex(openIndexDb(":memory:"), "a:p", []);
    idx.addPage(
      [
        { block: 5n, logIndex: 1, kind: "unfollow", wallet: W(1), token: T(0), uri: null, hash: null },
        { block: 5n, logIndex: 0, kind: "follow", wallet: W(1), token: T(0), uri: null, hash: null },
      ],
      5n,
    );
    expect(idx.counts()).toMatchObject({ followers: 0, distinctUsers: 0 });
  });

  it("a new deployment (other contracts) starts a fresh index", () => {
    const db = openIndexDb(":memory:");
    new SepoliaIndex(db, "a:p", []).addPage([{ block: 1n, logIndex: 0, kind: "pass", wallet: W(1), token: null, uri: null, hash: null }], 10n);
    expect(new SepoliaIndex(db, "a:p", []).lastBlock()).toBe(10n);
    const fresh = new SepoliaIndex(db, "b:q", []);
    expect([fresh.lastBlock(), fresh.counts().passes]).toEqual([null, 0]);
  });
});

describe("syncIndex", () => {
  const A = W(0xaa) as `0x${string}`;
  const P = W(0xbb) as `0x${string}`;
  function fakeClient(head: bigint, maxRange: bigint) {
    const calls: [bigint, bigint][] = [];
    const client = {
      getBlockNumber: async () => head,
      getLogs: async ({ address, fromBlock, toBlock }: { address: string; fromBlock: bigint; toBlock: bigint }) => {
        if (toBlock - fromBlock + 1n > maxRange) throw new Error("range too wide");
        if (address === A) calls.push([fromBlock, toBlock]);
        // One pass per page at its first block, from wallet = page number.
        return address === P ? [{ eventName: "PassIssued", blockNumber: fromBlock, logIndex: 0, args: { holder: W(Number(fromBlock)) } }] : [];
      },
    };
    return { client: client as never, calls };
  }

  it("pages within the range limit, stops at maxPages, resumes from the cursor and reaches head less confirmations", async () => {
    const idx = new SepoliaIndex(openIndexDb(":memory:"), "a:p", []);
    const d = { agent: A, pass: P, deployBlock: 1000 };
    const { client, calls } = fakeClient(1452n, 200n);
    const o = { page: 200n, maxPages: 2, confirm: 2n };
    expect(await syncIndex(client, idx, d, o)).toBe(false);
    expect(calls).toEqual([[1000n, 1199n], [1200n, 1399n]]);
    expect(await syncIndex(client, idx, d, o)).toBe(true);
    expect(calls.at(-1)).toEqual([1400n, 1450n]);
    expect([idx.lastBlock(), idx.counts().distinctUsers]).toEqual([1450n, 3]);
    expect(await syncIndex(client, idx, d, o)).toBe(true);
    expect(calls).toHaveLength(3);
  });

  it("a failed page leaves the cursor where it was", async () => {
    const idx = new SepoliaIndex(openIndexDb(":memory:"), "a:p", []);
    const { client } = fakeClient(2000n, 100n);
    await expect(syncIndex(client, idx, { agent: A, pass: P, deployBlock: 1000 }, { page: 200n, maxPages: 3, confirm: 0n })).rejects.toThrow();
    expect(idx.lastBlock()).toBeNull();
  });
});

describe("sepoliaStats", () => {
  it("reports users and agent notices apart, links contracts and project wallets per chain", () => {
    const idx = new SepoliaIndex(openIndexDb(":memory:"), "a:p", [W(9)]);
    idx.addPage(
      [
        { block: 1n, logIndex: 0, kind: "notice", wallet: null, token: null, uri: "u/1", hash: "0x1" },
        { block: 1n, logIndex: 1, kind: "pass", wallet: W(1), token: null, uri: null, hash: null },
        { block: 1n, logIndex: 2, kind: "pass", wallet: W(9), token: null, uri: null, hash: null },
      ],
      7n,
    );
    const s = sepoliaStats(
      idx,
      {
        chainId: 84532,
        explorer: "https://sep.example/",
        explorers: { "8453": "https://main.example" },
        agent: W(0xaa) as `0x${string}`,
        pass: W(0xbb) as `0x${string}`,
        deployBlock: 1,
        projectWallets: [
          { role: "attester", chainId: 8453, address: W(9) as `0x${string}` },
          { role: "faucet-1", chainId: 11155111, address: W(8) as `0x${string}` },
        ],
      },
      true,
    );
    expect(s).toMatchObject({ chainId: 84532, distinctUsers: 1, agentNotices: 1, projectHits: 1, asOfBlock: "7", catchingUp: false });
    expect("notices" in s).toBe(false);
    expect(s.contracts.agent.url).toBe(`https://sep.example/address/${W(0xaa)}`);
    expect(s.projectWalletsExcluded.map((w) => w.url)).toEqual([`https://main.example/address/${W(9)}`, `https://sep.example/address/${W(8)}`]);
  });
});
