// Exactly one onchain transaction per notice (SP4b, KP22) against a fake chain that keeps Notice logs: notices older than
// fromId are never sent, a crash between send and save is reconciled from the logs instead of sent again, a failed or
// vanished transaction is sent again only after the checks, and a pending one waits.
import { describe, expect, it } from "vitest";
import { noticeCycle, type NoticePoster, type NoticeSettings } from "../../src/agent/cycle.js";
import { openIntents } from "../../src/agent/sends.js";
import { noticeById } from "../../src/agent/store.js";
import { upsertTokens } from "../../src/engine/db.js";
import type { Hex } from "../../src/engine/types.js";
import { A, B, WAD, change, freshDb, readToken, row } from "./fixture.js";

const T0 = new Date("2026-12-08T00:00:00Z");
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const OFF: NoticeSettings = { onchain: false, perDay: 20, attesterMinNotices: 1, publicUrl: "https://example.test", fromId: 0, reconcileGraceS: 600 };

/** A chain with Notice logs; `crash` makes the next post throw after the node accepted it (log written, nothing returned). */
function fakeChain() {
  const logs: { uri: string; txHash: Hex; id: bigint }[] = [];
  const txs = new Map<Hex, "pending" | "success" | "failed">();
  const c = { crash: false, fail: false, pending: false, logsDown: false, sends: 0 };
  const searches: (bigint | null)[] = [];
  const poster: NoticePoster = {
    chainId: 84532,
    isListed: async () => true,
    list: async () => "0x01",
    post: async (_t, _k, _h, uri, onSent) => {
      c.sends++;
      const txHash = `0x${c.sends.toString(16).padStart(64, "0")}` as Hex;
      onSent(txHash);
      if (c.fail) {
        txs.set(txHash, "failed");
        throw new Error("reverted");
      }
      if (c.pending) {
        txs.set(txHash, "pending");
        throw new Error("timeout");
      }
      const id = BigInt(logs.length + 1);
      logs.push({ uri, txHash, id });
      txs.set(txHash, "success");
      if (c.crash) throw new Error("crash after send");
      return { txHash, id };
    },
    head: async () => 100n,
    findNotice: async (_t, _k, uri, fromBlock) => {
      searches.push(fromBlock);
      if (c.logsDown) throw new Error("eth_getLogs refused");
      return logs.find((l) => l.uri === uri) ?? null;
    },
    txState: async (h) => txs.get(h) ?? "missing",
    lowFunds: async () => false,
  };
  return { poster, logs, txs, c, searches };
}

/** Seeds A, then records one new notice for B (kind 1) with the switch on; returns its id. */
async function oneQueued() {
  const db = freshDb();
  readToken(db, A, "NVDAc", 100n, WAD);
  await noticeCycle(db, OFF, T0, null);
  readToken(db, B, "AAPLc", 100n, WAD);
  return db;
}

describe("onchain notices (one transaction per notice)", () => {
  it("posts a new notice once and never again on later cycles", async () => {
    const on = { ...OFF, onchain: true };
    const db = await oneQueued();
    const ch = fakeChain();
    const r = await noticeCycle(db, on, at(1), ch.poster);
    expect(r.posted).toHaveLength(1);
    expect(noticeById(db, r.posted[0]!)).toMatchObject({ status: "posted", chainId: 84532, onchainId: "1" });
    await noticeCycle(db, on, at(2), ch.poster);
    await noticeCycle(db, on, at(30), ch.poster);
    expect(ch.logs.map((l) => l.uri)).toEqual([`https://example.test/n/${r.posted[0]}.json`]);
  });

  it("a crash between send and save is reconciled from the Notice log, not sent twice", async () => {
    const on = { ...OFF, onchain: true };
    const db = await oneQueued();
    const ch = fakeChain();
    ch.c.crash = true;
    await expect(noticeCycle(db, on, at(1), ch.poster)).rejects.toThrow("crash after send");
    expect(openIntents(db)).toHaveLength(1);
    ch.c.crash = false;
    const r = await noticeCycle(db, on, at(60), ch.poster);
    expect(r.reconciled).toHaveLength(1);
    expect(r.posted).toEqual([]);
    expect(ch.c.sends).toBe(1);
    expect(new Set(ch.logs.map((l) => l.uri)).size).toBe(ch.logs.length);
    expect(noticeById(db, r.reconciled[0]!)).toMatchObject({ status: "posted", txHash: ch.logs[0]!.txHash, chainId: 84532 });
    expect(openIntents(db)).toEqual([]);
  });

  it("notices recorded before fromId are never sent (no back-fill)", async () => {
    const db = freshDb();
    upsertTokens(db, [row(A, "NVDAc")], T0.toISOString());
    readToken(db, A, "NVDAc", 100n, WAD);
    await noticeCycle(db, OFF, T0, null);
    readToken(db, B, "AAPLc", 100n, WAD);
    const on = { ...OFF, onchain: true, fromId: 99 };
    const ch = fakeChain();
    const r = await noticeCycle(db, on, at(1), ch.poster);
    expect(r.recorded).toHaveLength(1);
    expect(r.posted).toEqual([]);
    expect(ch.c.sends).toBe(0);
    expect(noticeById(db, r.recorded[0]!)?.status).toBe("queued");
  });

  it("a pending transaction waits; a failed one is sent again once", async () => {
    const on = { ...OFF, onchain: true };
    const db = await oneQueued();
    const ch = fakeChain();
    ch.c.pending = true;
    await expect(noticeCycle(db, on, at(1), ch.poster)).rejects.toThrow("timeout");
    ch.c.pending = false;
    const w = await noticeCycle(db, on, at(120), ch.poster);
    expect(w.waiting).toHaveLength(1);
    expect(ch.c.sends).toBe(1);
    // The node reports the pending tx as reverted: the intent is dropped and the notice goes out once.
    ch.txs.set(`0x${(1).toString(16).padStart(64, "0")}` as Hex, "failed");
    const r = await noticeCycle(db, on, at(121), ch.poster);
    expect(r.posted).toHaveLength(1);
    expect(ch.logs).toHaveLength(1);
  });

  it("no tx and no log: waits for the grace period, then sends once", async () => {
    const on = { ...OFF, onchain: true };
    const db = await oneQueued();
    const ch = fakeChain();
    ch.c.fail = true;
    await expect(noticeCycle(db, on, at(1), ch.poster)).rejects.toThrow("reverted");
    ch.c.fail = false;
    ch.txs.clear(); // the node forgot the transaction
    const w = await noticeCycle(db, on, at(5), ch.poster);
    expect(w.waiting).toHaveLength(1);
    expect(ch.c.sends).toBe(1);
    const r = await noticeCycle(db, on, at(1 + 11), ch.poster);
    expect(r.posted).toHaveLength(1);
    expect(ch.logs).toHaveLength(1);
  });

  it("a log read that fails keeps the intent and sends nothing; the search starts at the stored head", async () => {
    const on = { ...OFF, onchain: true };
    const db = await oneQueued();
    const ch = fakeChain();
    ch.c.crash = true;
    await expect(noticeCycle(db, on, at(1), ch.poster)).rejects.toThrow("crash after send");
    ch.c.crash = false;
    ch.c.logsDown = true;
    await expect(noticeCycle(db, on, at(60), ch.poster)).rejects.toThrow("eth_getLogs refused");
    await expect(noticeCycle(db, on, at(120), ch.poster)).rejects.toThrow("eth_getLogs refused");
    expect(ch.c.sends).toBe(1);
    expect(openIntents(db)).toHaveLength(1);
    expect(ch.searches).toEqual([100n, 100n]);
    ch.c.logsDown = false;
    const r = await noticeCycle(db, on, at(180), ch.poster);
    expect(r.reconciled).toHaveLength(1);
    expect(ch.c.sends).toBe(1);
  });

  it("a waiting intent counts against the daily cap", async () => {
    const on = { ...OFF, onchain: true, perDay: 1 };
    const db = freshDb();
    readToken(db, A, "NVDAc", 100n, WAD);
    await noticeCycle(db, OFF, T0, null);
    readToken(db, B, "AAPLc", 100n, WAD);
    const ch = fakeChain();
    ch.c.pending = true;
    await expect(noticeCycle(db, on, at(1), ch.poster)).rejects.toThrow("timeout");
    ch.c.pending = false;
    readToken(db, A, "NVDAc", 101n, 2n * WAD, null, [change(A, 101n, WAD, 2n * WAD)]);
    const r = await noticeCycle(db, on, at(2), ch.poster);
    expect(r.recorded.length).toBeGreaterThan(0);
    expect(r.waiting).toHaveLength(1);
    expect(r.posted).toEqual([]);
    expect(ch.c.sends).toBe(1);
  });
});
