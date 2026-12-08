import Fastify from "fastify";
import { keccak256, stringToHex } from "viem";
import { describe, expect, it } from "vitest";
import { insertNotice } from "../../src/agent/store.js";
import { openDb } from "../../src/engine/db.js";
import { registerNoticeRoutes, type NoticeText } from "../../src/web/notices.js";
import { noticeText } from "../../src/web/og-text.js";
import { A, freshDb } from "./fixture.js";

const TEXT: NoticeText = { feedTitle: "Feed <T>", feedDescription: "D & d", item: "{symbol}: {kind}", kinds: { "3": "multiplier changed" } };

async function app(db = freshDb()) {
  const a = Fastify();
  registerNoticeRoutes(a, { db, limit: 10, publicUrl: "https://example.test", explorer: "https://scan.test", text: TEXT });
  a.setNotFoundHandler((_req, reply) => reply.code(404).send("spa"));
  return { a, db };
}

describe("notice routes", () => {
  it("/n/<id>.json serves the exact hashed bytes; /n/<id> falls through to the page", async () => {
    const { a, db } = await app();
    const id = insertNotice(db, { kind: 3, token: A, symbol: "NVDAc", ref: "150", before: "1", after: "2", block: "150", timestamp: 1, source: "chain" }, "offchain", "2026-11-16T00:00:00Z")!;
    const r = await a.inject(`/n/${id}.json`);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toContain("application/json");
    expect(keccak256(stringToHex(r.body))).toBe(r.headers["x-data-hash"]);
    expect((await a.inject("/n/999.json")).statusCode).toBe(404);
    expect((await a.inject(`/n/${id}`)).body).toBe("spa");
    const v = (await a.inject(`/api/notices/${id}`)).json() as { doc: Record<string, string>; document: string; status: string };
    expect(v).toMatchObject({ doc: { kind: "3", block: "150" }, document: `https://example.test/n/${id}.json`, status: "offchain" });
    expect((await a.inject("/api/notices/x1")).statusCode).toBe(404);
  });

  it("feeds list notices with escaped XML and JSON Feed fields", async () => {
    const { a, db } = await app();
    insertNotice(db, { kind: 3, token: A, symbol: "NVDAc", ref: "150", before: "1", after: "2", block: "150", timestamp: 1, source: "chain" }, "offchain", "2026-11-16T00:00:00Z");
    const x = await a.inject("/feed.xml");
    expect(x.headers["content-type"]).toContain("application/rss+xml");
    expect(x.body).toContain("<title>Feed &lt;T&gt;</title>");
    expect(x.body).toContain("<title>NVDAc: multiplier changed</title>");
    const j = (await a.inject("/feed.json")).json() as { version: string; items: { url: string; _pegang: { status: string; tx: null } }[] };
    expect(j.version).toBe("https://jsonfeed.org/version/1.1");
    expect(j.items[0]).toMatchObject({ url: "https://example.test/n/1.json", _pegang: { status: "offchain", tx: null } });
    // JR4: the home strip shows the block each notice was read at, taken from the stored document.
    expect(j.items[0]!._pegang).toMatchObject({ block: "150" });
  });

  it("serves empty feeds when the agent has not created the notice tables yet", async () => {
    const { a } = await app(openDb(":memory:"));
    expect(((await a.inject("/feed.json")).json() as { items: unknown[] }).items).toEqual([]);
    expect((await a.inject("/n/1.json")).statusCode).toBe(404);
  });

  it("shipped text has a label for every notice kind (1-5 detector, 6 weekly report)", () => {
    expect(Object.keys(noticeText().kinds).sort()).toEqual(["1", "2", "3", "4", "5", "6"]);
  });
});
