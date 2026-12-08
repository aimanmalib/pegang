import { describe, expect, it } from "vitest";
import { noticeCycle, type NoticePoster, type NoticeSettings } from "../../src/agent/cycle.js";
import { latestNotices, noticeById } from "../../src/agent/store.js";
import { saveReading, upsertTokens } from "../../src/engine/db.js";
import type { Hex } from "../../src/engine/types.js";
import { A, B, WAD, change, freshDb, readToken, row } from "./fixture.js";

const OFF: NoticeSettings = { onchain: false, perDay: 2, attesterMinNotices: 200, publicUrl: "https://example.test", fromId: 0, reconcileGraceS: 600 };
const T0 = new Date("2026-11-16T00:00:00Z");
const later = (min: number) => new Date(T0.getTime() + min * 60_000);

function fakePoster(listed: Set<string>, low = false) {
  const calls: string[] = [];
  let next = 0n;
  const p: NoticePoster = {
    chainId: 84532,
    head: async () => 0n,
    findNotice: async () => null,
    txState: async () => "missing",
    isListed: async (t) => listed.has(t),
    list: async (t: Hex) => {
      calls.push(`list ${t}`);
      listed.add(t);
      return "0xaa";
    },
    post: async (t, kind, hash, uri) => {
      calls.push(`post ${t} ${kind} ${hash.slice(0, 6)} ${uri}`);
      return { txHash: "0xbb", id: next++ };
    },
    lowFunds: async () => low,
  };
  return { p, calls };
}

describe("noticeCycle", () => {
  it("first run seeds the baseline without notices; a later change is recorded once (idempotent)", async () => {
    const db = freshDb();
    readToken(db, A, "NVDAc", 100n, WAD);
    expect((await noticeCycle(db, OFF, T0, null)).seeded).toBe(1);
    expect(latestNotices(db, 10)).toEqual([]);
    expect((await noticeCycle(db, OFF, later(5), null)).recorded).toEqual([]);

    const c = change(A, 150n, WAD, WAD + 7n);
    saveReading(db, { token: A, block: 160n, multiplier: WAD + 7n, newUIMultiplier: WAD + 7n, effectiveAt: 0n }, [c], later(10).toISOString());
    const r = await noticeCycle(db, OFF, later(10), null);
    expect(r.recorded).toHaveLength(1);
    const n = noticeById(db, r.recorded[0]!)!;
    expect(n).toMatchObject({ kind: 3, ref: "150", status: "offchain", symbol: "NVDAc" });
    expect(JSON.parse(n.body)).toMatchObject({ kind: "3", block: "150" });
    expect((await noticeCycle(db, OFF, later(15), null)).recorded).toEqual([]);
    expect(latestNotices(db, 10)).toHaveLength(1);
  });

  it("a token added after the seed gets one kind 1 notice once it has a reading; tokens known at the seed do not", async () => {
    const db = freshDb();
    upsertTokens(db, [row(A, "NVDAc")], T0.toISOString());
    await noticeCycle(db, OFF, T0, null);
    upsertTokens(db, [row(B, "AAPLc")], later(1).toISOString());
    expect((await noticeCycle(db, OFF, later(2), null)).recorded).toEqual([]);
    readToken(db, A, "NVDAc", 100n, WAD, null, [change(A, 50n, WAD - 1n, WAD)]);
    readToken(db, B, "AAPLc", 100n, WAD, null, [change(B, 60n, WAD - 1n, WAD)]);
    const r = await noticeCycle(db, OFF, later(3), null);
    expect(r.events.map((e) => [e.symbol, e.kind])).toEqual([["AAPLc", 1]]);
    expect((await noticeCycle(db, OFF, later(4), null)).recorded).toEqual([]);
  });

  it("with the switch on, posts queued notices up to the daily cap, lists a token first, warns once a day", async () => {
    const db = freshDb();
    readToken(db, A, "NVDAc", 100n, WAD);
    await noticeCycle(db, OFF, T0, null);
    readToken(db, B, "AAPLc", 100n, WAD);
    const on = { ...OFF, onchain: true };
    const { p, calls } = fakePoster(new Set([A]), true);
    upsertTokens(db, [row(A, "NVDAc", "transfer")], later(1).toISOString());
    const r = await noticeCycle(db, on, later(1), p);
    expect(r.recorded).toHaveLength(2);
    expect(r.posted).toEqual(r.recorded);
    expect(calls).toEqual([expect.stringMatching(new RegExp(`^post ${A} 5 0x.{4} https://example.test/n/1\\.json$`)), `list ${B}`, expect.stringMatching(new RegExp(`^post ${B} 1 `))]);
    expect(r.warns).toEqual(["attester_low"]);
    expect(noticeById(db, r.posted[0]!)).toMatchObject({ status: "posted", txHash: "0xbb", onchainId: "0" });

    upsertTokens(db, [row(A, "NVDAc", null)], later(2).toISOString());
    const r2 = await noticeCycle(db, on, later(2), p);
    expect(r2.recorded).toHaveLength(1);
    expect(r2.posted).toEqual([]);
    expect(r2.queued).toBe(1);
    expect(r2.warns).toEqual(["daily_cap"]);
    expect((await noticeCycle(db, on, later(3), p)).warns).toEqual([]);
  });

  it("with the switch off, nothing is posted even when a poster is given", async () => {
    const db = freshDb();
    await noticeCycle(db, OFF, T0, null);
    readToken(db, A, "NVDAc", 100n, WAD);
    const { p, calls } = fakePoster(new Set());
    const r = await noticeCycle(db, OFF, later(1), p);
    expect(r.recorded).toHaveLength(1);
    expect(calls).toEqual([]);
    expect(noticeById(db, r.recorded[0]!)?.status).toBe("offchain");
  });
});
