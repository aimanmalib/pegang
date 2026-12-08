import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { insertNotice } from "../../src/agent/store.js";
import { loadConfig, loadMessages } from "../../src/config.js";
import type { Hex } from "../../src/engine/types.js";
import { arrangeFeed, groupedFeed, type FeedGrouping } from "../../src/web/feed-groups.js";
import { registerNoticeRoutes, type NoticeText } from "../../src/web/notices.js";
import { freshDb } from "../agent/fixture.js";

// Frozen grouping for the tests (shape of limits.json web.feed_groups), so an owner edit of the config does not move them.
const G: FeedGrouping = { priority_kinds: [2, 3, 4], group_kinds: [1], scan_limit: 1000 };
const TEXT: NoticeText = { feedTitle: "F", feedDescription: "D", item: "{symbol}: {kind}", kinds: { "1": "new token minted", "3": "multiplier changed" }, groups: { "1": "{count} new tokens listed on {date}" } };
const token = (i: number): Hex => `0x${i.toString(16).padStart(40, "0")}` as Hex;

function seed() {
  const db = freshDb();
  // 101 minted notices over three UTC days (50 + 50 + 1), then two multiplier notices recorded before the last mints.
  for (let i = 0; i < 101; i++) {
    const day = i < 50 ? "2026-12-01" : i < 100 ? "2026-12-02" : "2026-12-03";
    const at = `${day}T${String(i % 24).padStart(2, "0")}:00:00Z`;
    if (i === 60) insertNotice(db, { kind: 3, token: token(900), symbol: "NVDAc", ref: "150", before: "1", after: "2", block: "150", timestamp: 1, source: "chain" }, "offchain", "2026-12-02T01:00:00Z");
    if (i === 70) insertNotice(db, { kind: 2, token: token(901), symbol: "AAPLc", ref: "160", before: "1", after: "2", block: "160", timestamp: 1, source: "chain" }, "offchain", "2026-12-02T02:00:00Z");
    insertNotice(db, { kind: 1, token: token(i + 1), symbol: `T${i}c`, ref: "minted", before: null, after: `T${i}c`, block: String(10 + i), timestamp: 1, source: "chain" }, "offchain", at);
  }
  return db;
}

describe("feed grouping (H3)", () => {
  it("101 minted notices become at most one entry per UTC day, multiplier notices first", () => {
    const entries = groupedFeed(seed(), G, 50);
    expect(entries.slice(0, 2).map((e) => (e.type === "notice" ? e.notice.kind : -1))).toEqual([2, 3]);
    const rest = entries.slice(2);
    // Two folded days and one single-notice day (shown as a plain notice): three rows for 101 notices.
    expect(rest).toHaveLength(3);
    expect(rest.map((e) => (e.type === "group" ? `${e.day}:${e.notices.length}` : `single:${e.notice.symbol}`))).toEqual(["single:T100c", "2026-12-02:50", "2026-12-01:50"]);
    const days = rest.map((e) => (e.type === "group" ? e.day : e.notice.createdAt.slice(0, 10)));
    expect(new Set(days).size).toBe(days.length);
  });

  it("puts a multiplier notice above newer minted notices whatever order the rows arrive in", () => {
    const mk = (id: number, kind: number, createdAt: string) => ({ id, kind, token: token(id), ref: "r", symbol: `S${id}`, body: "{}", dataHash: "0x" as Hex, createdAt, status: "offchain" as const, txHash: null, onchainId: null, postedAt: null, chainId: null });
    const priority = [mk(1, 3, "2026-11-01T00:00:00Z")];
    const rest = [mk(5, 1, "2026-12-01T00:00:00Z"), mk(6, 1, "2026-12-01T01:00:00Z"), mk(7, 5, "2026-12-02T00:00:00Z")];
    const out = arrangeFeed(priority, rest, G, 10);
    expect(out.map((e) => (e.type === "notice" ? e.notice.id : `g${e.notices.length}`))).toEqual([1, 7, "g2"]);
    expect(arrangeFeed(priority, rest, G, 2)).toHaveLength(2);
  });

  it("/feed.json and /api/feed/notices serve the grouped list; /feed.xml and /api/notices stay flat", async () => {
    const db = seed();
    const a = Fastify();
    registerNoticeRoutes(a, { db, limit: 200, publicUrl: "https://example.test", explorer: "https://scan.test", text: TEXT, grouping: G });
    const j = (await a.inject("/feed.json")).json() as { items: { id: string; title: string; url: string; content_text: string }[] };
    expect(j.items).toHaveLength(5);
    expect(j.items[0]!.title).toBe("AAPLc: 2");
    expect(j.items[1]!.title).toBe("NVDAc: multiplier changed");
    expect(j.items[3]).toMatchObject({ id: "day-1-2026-12-02", url: "https://example.test/feed#day-1-2026-12-02", title: "50 new tokens listed on 2 Dec 2026" });
    expect(j.items[3]!.content_text.split(", ")).toHaveLength(50);
    const api = (await a.inject("/api/feed/notices")).json() as { type: string; count?: number }[];
    expect(api.map((e) => e.type)).toEqual(["notice", "notice", "notice", "group", "group"]);
    expect(api[3]!.count).toBe(50);
    expect((await a.inject("/api/notices")).json()).toHaveLength(103);
    expect((await a.inject("/feed.xml")).body.match(/<item>/g)).toHaveLength(103);
  });

  it("shipped config folds only kinds that have a day title in both languages", () => {
    const g = loadConfig<{ web: { feed_groups: FeedGrouping } }>("limits").web.feed_groups;
    for (const lang of ["en", "ms"] as const) {
      const groups = (loadMessages(lang) as { notices: { groups: Record<string, string> } }).notices.groups;
      for (const k of g.group_kinds) expect(groups[String(k)]).toMatch(/\{count\}.*\{date\}|\{date\}.*\{count\}/);
    }
    expect(g.priority_kinds.filter((k) => g.group_kinds.includes(k))).toEqual([]);
  });
});
