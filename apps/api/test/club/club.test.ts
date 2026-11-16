// Club page data (PRD 4.8): holder counts from a recorded GeckoTerminal answer, ClubJoined reads against a fake client,
// and GET /api/c/<symbol> with and without contracts (offline).
import { readFileSync } from "node:fs";
import Fastify from "fastify";
import type { PublicClient } from "viem";
import { describe, expect, it } from "vitest";
import { insertNotice, openNoticeTables } from "../../src/agent/store.js";
import { recentJoins } from "../../src/club/chain.js";
import { holderCounts, parseHolders } from "../../src/club/holders.js";
import { registerClubRoutes, type ClubDeps } from "../../src/club/routes.js";
import { loadConfig } from "../../src/config.js";
import { openDb, upsertTokens } from "../../src/engine/db.js";
import type { Hex } from "../../src/engine/types.js";
import type { HolderRead, PassReader } from "../../src/pass/chain.js";
import { noticeText } from "../../src/web/og-text.js";

const TOKEN = "0xb20000000000000000000078ee7ce2fe4908108c" as Hex;
const OTHER = "0xb2000000000000000000000000000000000000a2" as Hex;
const INTERNAL = "0x00000000000000000000000000000000000000f1" as Hex;
const addr = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Hex;
const limits = loadConfig<{ club: { notices_max: number; members_max: number } }>("limits").club;
const recorded = JSON.parse(readFileSync(new URL("../../../../evidence/fixtures/token-info.json", import.meta.url), "utf8")) as {
  tokens: Record<string, { body: unknown }>;
};

describe("holder counts", () => {
  it("reads count and GeckoTerminal's time from a recorded token info answer", () => {
    const h = parseHolders(recorded.tokens[TOKEN]?.body, 7);
    expect(h).toMatchObject({ fetchedAt: 7 });
    expect(Number.isSafeInteger(h?.count) && (h?.count ?? 0) > 0).toBe(true);
    expect(typeof h?.updatedAt).toBe("string");
    expect(parseHolders({ data: { attributes: {} } }, 1)).toBeNull();
    expect(parseHolders(null, 1)).toBeNull();
  });

  it("asks once per cache window, keeps the last count on failure and pauses after 429", async () => {
    let now = 1000;
    const answers = [
      { status: 200, body: { data: { attributes: { holders: { count: 10, last_updated: "2026-11-16T00:00:00Z" } } } } },
      { status: 500, body: null },
      { status: 429, body: null },
    ];
    const urls: string[] = [];
    const get = async (url: string) => {
      urls.push(url);
      return answers.shift() ?? { status: 200, body: { data: { attributes: { holders: { count: 12 } } } } };
    };
    const counts = holderCounts(get, "https://gt.test", { holders_cache_s: 60, holders_stop_after_refusal_s: 600 }, () => now);
    expect((await counts(TOKEN))?.count).toBe(10);
    expect((await counts(TOKEN))?.count).toBe(10);
    expect(urls).toEqual([`https://gt.test/networks/base/tokens/${TOKEN}/info`]);
    now += 61;
    expect((await counts(TOKEN))?.count).toBe(10); // 500 keeps the last count
    expect((await counts(TOKEN))?.count).toBe(10); // 429 keeps it and pauses
    expect(urls).toHaveLength(3);
    now += 300;
    await counts(TOKEN);
    expect(urls).toHaveLength(3);
    now += 301;
    expect((await counts(TOKEN))?.count).toBe(12);
    expect(await counts(OTHER)).toEqual({ count: 12, updatedAt: null, fetchedAt: now });
  });
});

/** Fake viem client: ClubJoined logs by block, inClub answers by holder. */
function fakeClient(head: bigint, joins: { holder: Hex; block: bigint }[], left: Set<string>, ranges: [bigint, bigint][], fail = false) {
  return {
    getBlockNumber: async () => head,
    getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
      ranges.push([fromBlock, toBlock]);
      if (fail) throw new Error("HTTP 403");
      return joins.filter((j) => j.block >= fromBlock && j.block <= toBlock).map((j) => ({ args: { holder: j.holder, token: TOKEN }, blockNumber: j.block }));
    },
    readContract: async ({ args }: { args: [Hex, Hex] }) => !left.has(args[0].toLowerCase()),
  } as unknown as PublicClient;
}

describe("recent club joins", () => {
  const l = { members_max: 2, members_lookback_blocks: 250, logs_chunk_blocks: 100 };

  it("reads newest chunks first, keeps members still in the club and leaves internal wallets out", async () => {
    const ranges: [bigint, bigint][] = [];
    const joins = [
      { holder: addr(1), block: 760n },
      { holder: INTERNAL, block: 950n },
      { holder: addr(2), block: 960n },
      { holder: addr(3), block: 990n },
      { holder: addr(2), block: 995n },
    ];
    const read = recentJoins(fakeClient(1000n, joins, new Set([addr(3)]), ranges), addr(99), l, 0);
    const r = await read(TOKEN, [INTERNAL]);
    expect(r).toEqual({ block: 1000n, members: [{ address: addr(2), block: 995n }, { address: addr(1), block: 760n }] });
    expect(ranges).toEqual([
      [901n, 1000n],
      [801n, 900n],
      [750n, 800n],
    ]);
  });

  it("gives null when the log query is refused", async () => {
    const read = recentJoins(fakeClient(1000n, [], new Set(), [], true), addr(99), l, 0);
    expect(await read(TOKEN, [])).toBeNull();
  });
});

function db() {
  const d = openDb(":memory:");
  upsertTokens(
    d,
    [TOKEN, OTHER].map((address, i) => ({ address, symbol: ["NVDAc", "AAPLc"][i] as string, name: "Fixture Corp", decimals: 8, first_mint_date: null, api_multiplier: null, nav_price: null, nav_price_updated_at: null, paused_features: null, monitored: 1 })),
    "2026-11-15T00:00:00Z",
  );
  openNoticeTables(d);
  insertNotice(d, { kind: 2, token: TOKEN, symbol: "NVDAc", ref: "a", before: "1", after: "2", block: "100", timestamp: 1000, source: "chain" }, "offchain", "2026-11-15T00:00:00Z");
  insertNotice(d, { kind: 2, token: OTHER, symbol: "AAPLc", ref: "b", before: "1", after: "2", block: "100", timestamp: 1000, source: "chain" }, "offchain", "2026-11-15T00:00:00Z");
  return d;
}

function reader(): PassReader {
  const none: HolderRead = { block: 100n, id: 0n, since: 0n, clubs: [], receipts: 0n };
  return {
    contracts: { chainId: 31337, agent: addr(0xc1), pass: addr(0xc2), rpc: "http://127.0.0.1:1" },
    holder: async (a) => (a === INTERNAL ? { ...none, id: 1n, clubs: [TOKEN] } : none),
    ownerOf: async () => null,
    totals: async (tokens) => ({ block: 120n, passes: 4n, minted: 4n, notices: 0n, clubSizes: tokens.map(() => 5n) }),
    balances: async () => ({ block: 120n, balances: [], listed: [] }),
  };
}

const deps = (over: Partial<ClubDeps>): ClubDeps => ({
  db: db(),
  reader: null,
  joins: null,
  holders: async () => ({ count: 40, updatedAt: "2026-11-16T00:00:00Z", fetchedAt: 9 }),
  internal: [INTERNAL],
  limits,
  publicUrl: "https://example.test",
  explorer: "https://basescan.test",
  noticeText: noticeText(),
  ...over,
});

async function get(d: ClubDeps, path: string) {
  const app = Fastify();
  registerClubRoutes(app, d);
  return app.inject({ method: "GET", url: path });
}

describe("GET /api/c/<symbol>", () => {
  it("answers not live with the token, holder count and the token's own notices before the contracts exist", async () => {
    const res = await get(deps({}), "/api/c/nvdac");
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b).toMatchObject({ symbol: "NVDAc", address: TOKEN, live: false, size: null, members: null, share: null, holders: { count: 40 } });
    expect(b.notices).toHaveLength(1);
    expect(b.notices[0]).toMatchObject({ symbol: "NVDAc", document: "https://example.test/n/1.json" });
  });

  it("gives club size without internal wallets, the share of holders and the latest members", async () => {
    const joins = async () => ({ block: 120n, members: [{ address: addr(2), block: 110n }] });
    const b = (await get(deps({ reader: reader(), joins }), "/api/c/NVDAc")).json();
    expect(b).toMatchObject({ live: true, size: { block: "120", size: 4, internalIn: 1 }, share: 0.1, members: { block: "120", list: [{ address: addr(2), block: "110" }] } });
    const other = (await get(deps({ reader: reader(), joins: async () => null, holders: async () => null }), "/api/c/AAPLc")).json();
    expect(other).toMatchObject({ size: { size: 5, internalIn: 0 }, share: null, members: null, holders: null });
  });

  it("answers 404 for a symbol Pegang does not monitor", async () => {
    expect((await get(deps({}), "/api/c/NOPE")).statusCode).toBe(404);
  });
});
