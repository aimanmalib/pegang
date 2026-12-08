// noticePoster.findNotice against a fake RPC that refuses eth_getLogs ranges wider than 200 blocks, as sepolia.base.org
// does: every page stays within the limit, the search starts at the intent's head less the margin (never before the
// deploy block), and a refused page throws instead of reporting "no log".
import { describe, expect, it } from "vitest";
import type { PublicClient, WalletClient } from "viem";
import { noticePoster } from "../../src/agent/post.js";
import type { Hex } from "../../src/engine/types.js";

const AGENT: Hex = "0x00000000000000000000000000000000000000c3";
const TOKEN: Hex = "0x00000000000000000000000000000000000000a1";
const RPC_MAX = 200n;

function fakeRpc(head: bigint, logAt: bigint | null, uri: string) {
  const ranges: [bigint, bigint][] = [];
  const client = {
    getBlockNumber: async () => head,
    getContractEvents: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
      if (toBlock - fromBlock + 1n > RPC_MAX) throw new Error("eth_getLogs is limited to a 200 range");
      ranges.push([fromBlock, toBlock]);
      if (logAt !== null && logAt >= fromBlock && logAt <= toBlock) return [{ transactionHash: "0xabc", args: { uri, id: 7n } }];
      return [];
    },
  } as unknown as PublicClient;
  return { client, ranges };
}

const poster = (client: PublicClient, pageBlocks: bigint) =>
  noticePoster({ client, wallet: {} as WalletClient, account: AGENT, chainId: 84532, agent: AGENT, suffix: "0x", deployBlock: 1000n, pageBlocks, marginBlocks: 20n, postGas: 1n });

describe("findNotice paging", () => {
  it("reads from the stored head less the margin in pages the RPC accepts", async () => {
    const r = fakeRpc(5000n, 4400n, "u");
    expect(await poster(r.client, 200n).findNotice(TOKEN, 1, "u", 4000n)).toEqual({ txHash: "0xabc", id: 7n });
    expect(r.ranges[0]![0]).toBe(3980n);
    expect(r.ranges.every(([a, b]) => b - a + 1n <= RPC_MAX)).toBe(true);
    expect(r.ranges).toHaveLength(3);
  });

  it("an intent without a stored head reads from the deploy block; the margin never goes below it", async () => {
    const r = fakeRpc(1500n, null, "u");
    expect(await poster(r.client, 200n).findNotice(TOKEN, 1, "u", null)).toBeNull();
    expect(r.ranges[0]![0]).toBe(1000n);
    expect(r.ranges.at(-1)![1]).toBe(1500n);
    const s = fakeRpc(1500n, null, "u");
    await poster(s.client, 200n).findNotice(TOKEN, 1, "u", 1005n);
    expect(s.ranges[0]![0]).toBe(1000n);
  });

  it("a page wider than the RPC allows throws instead of reporting no log", async () => {
    const r = fakeRpc(5000n, 4400n, "u");
    await expect(poster(r.client, 9000n).findNotice(TOKEN, 1, "u", 4000n)).rejects.toThrow("limited to a 200 range");
  });
});

describe("notice_sends from_block column", () => {
  it("is added in place to a table created before it, keeping rows; old rows read as null", async () => {
    const { openDb } = await import("../../src/engine/db.js");
    const { openNoticeTables } = await import("../../src/agent/store.js");
    const { openIntents } = await import("../../src/agent/sends.js");
    const db = openDb(":memory:");
    db.exec("CREATE TABLE notice_sends (notice_id INTEGER PRIMARY KEY, chain_id INTEGER NOT NULL, uri TEXT NOT NULL, intent_at TEXT NOT NULL, tx_hash TEXT)");
    db.prepare("INSERT INTO notice_sends VALUES (5, 84532, 'u', '2026-12-08T00:00:00Z', NULL)").run();
    openNoticeTables(db);
    db.prepare("INSERT INTO notices (id, token, kind, ref, symbol, body, data_hash, created_at, status) VALUES (5, '0xa1', 1, 'r', 'NVDAc', '{}', '0x00', '2026-12-08', 'queued')").run();
    expect(openIntents(db)).toEqual([{ noticeId: 5, chainId: 84532, uri: "u", intentAt: "2026-12-08T00:00:00Z", txHash: null, fromBlock: null }]);
  });
});
