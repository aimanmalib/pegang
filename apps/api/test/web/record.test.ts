// /api/stats and /v1/stats report what the notice agent recorded (PH 5 #4): an integer notice count from the agent
// tables, distributions, and the configured proof notice with its lead time computed from the stored times.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { insertNotice, markPosted, openNoticeTables } from "../../src/agent/store.js";
import { openDb, saveBootstrap, upsertTokens } from "../../src/engine/db.js";
import type { Hex } from "../../src/engine/types.js";
import type { PassDeps } from "../../src/pass/routes.js";
import { walletLookup } from "../../src/wallet/lookup.js";
import { proofNotice, recordedCounts } from "../../src/web/record.js";
import { buildServer } from "../../src/web/server.js";

const TOKEN = "0xb200000000000000000000397293cb8cda9a10c5" as Hex;
const WAD = 10n ** 18n;
const RECORDED = "2026-11-19T21:56:23.733Z";
const EFFECTIVE = 1795150800; // 2026-11-20T05:00:00Z

function seeded(withNotices = true) {
  const db = openDb(":memory:");
  upsertTokens(
    db,
    [{ address: TOKEN, symbol: "SNDKc", name: "Fixture Corp", decimals: 8, first_mint_date: null, api_multiplier: null, nav_price: null, nav_price_updated_at: null, paused_features: null, monitored: 1 }],
    "2026-11-15T00:00:00Z",
  );
  const change = { token: TOKEN, block: 100n, timestamp: 1000, before: WAD, after: WAD + 5n * 10n ** 14n, kind: "distribution" as const, logVerified: true };
  saveBootstrap(db, TOKEN, 50n, 120n, [change]);
  if (!withNotices) return db;
  openNoticeTables(db);
  insertNotice(db, { kind: 1, token: TOKEN, symbol: "SNDKc", ref: "minted", before: null, after: "SNDKc", block: "10", timestamp: 1000, source: "chain" }, "offchain", "2026-11-16T00:00:00.000Z");
  insertNotice(
    db,
    { kind: 2, token: TOKEN, symbol: "SNDKc", ref: `${EFFECTIVE}:${8n * WAD}`, before: WAD.toString(), after: (8n * WAD).toString(), block: "59675037", timestamp: EFFECTIVE - 25418, effectiveAt: String(EFFECTIVE), source: "chain" },
    "offchain",
    RECORDED,
  );
  const third = insertNotice(db, { kind: 3, token: TOKEN, symbol: "SNDKc", ref: "200", before: WAD.toString(), after: (8n * WAD).toString(), block: "200", timestamp: EFFECTIVE, source: "chain" }, "offchain", "2026-11-20T05:01:00.000Z");
  markPosted(db, third!, `0x${"ab".repeat(32)}` as Hex, "1", "2026-11-20T05:02:00.000Z");
  return db;
}

const dist = mkdtempSync(join(tmpdir(), "pegang-record-"));
writeFileSync(join(dist, "index.html"), "<!doctype html><head><title>t</title></head>");
afterAll(() => rmSync(dist, { recursive: true, force: true }));

const noChainPass = (): PassDeps => ({
  reader: null,
  candidates: () => [],
  dividendEvents: () => 0,
  internal: [],
  builderCode: "bc_test",
  limits: {} as PassDeps["limits"],
  publicUrl: "https://example.invalid",
  cardText: {} as PassDeps["cardText"],
  mintAllowed: () => false,
});

async function server(db = seeded(), proofNoticeId: number | null = 2) {
  return buildServer({
    db,
    lookup: walletLookup({ per_ip_per_minute: 2, cache_s: 60, last_good_ttl_s: 60, last_good_entries: 1, retry_after_s: 1 }, async () => {
      throw new Error("unused");
    }),
    trust: { proxy_cidrs: [], cloudflare_cidrs: [], blocked_mint_countries: [] },
    flags: { us_block_mint: true, mint_ui: false },
    feedLimit: 10,
    proofNotice: proofNoticeId,
    explorer: "https://example.invalid",
    webDist: dist,
    pass: () => noChainPass(),
  });
}

describe("recorded notice counts", () => {
  it("counts every recorded notice as an integer, with the onchain share and the oldest time", () => {
    expect(recordedCounts(seeded())).toEqual({ notices: 3, noticesOnchain: 1, noticesSince: "2026-11-16T00:00:00.000Z", distributions: 1 });
  });

  it("reports zero, not null, before the agent created its tables", () => {
    expect(recordedCounts(seeded(false))).toEqual({ notices: 0, noticesOnchain: 0, noticesSince: null, distributions: 1 });
  });

  it("serves the count on /api/stats and /v1/stats", async () => {
    const app = await server();
    const s = (await app.inject("/api/stats")).json() as Record<string, unknown>;
    expect(Number.isInteger(s.notices)).toBe(true);
    expect(s).toMatchObject({ notices: 3, noticesOnchain: 1, distributions: 1, passHolders: null });
    expect((await app.inject("/v1/stats")).json()).toEqual({ live: false, notices: 3, noticesOnchain: 1, noticesSince: "2026-11-16T00:00:00.000Z", distributions: 1 });
  });
});

describe("agent proof notice", () => {
  it("computes the lead from the recording time and the effective time", () => {
    const p = proofNotice(seeded(), 2);
    expect(p).toMatchObject({ id: 2, symbol: "SNDKc", kind: 2, block: "59675037", recordedAt: RECORDED, effectiveAt: EFFECTIVE });
    expect(p?.before).toBe(WAD.toString());
    expect(p?.after).toBe((8n * WAD).toString());
    // 05:00:00 minus 21:56:23 = 7 h 3 min 37 s
    expect(p?.leadS).toBe(7 * 3600 + 3 * 60 + 37);
  });

  it("is null for a notice without an effective time, a missing id, or no configured id", () => {
    const db = seeded();
    expect(proofNotice(db, 1)).toBeNull();
    expect(proofNotice(db, 999)).toBeNull();
    expect(proofNotice(db, null)).toBeNull();
    expect(proofNotice(seeded(false), 2)).toBeNull();
  });

  it("is part of /api/stats only when configured", async () => {
    expect(((await (await server()).inject("/api/stats")).json() as { proof: { id: number } | null }).proof?.id).toBe(2);
    expect(((await (await server(seeded(), null)).inject("/api/stats")).json() as { proof: unknown }).proof).toBeNull();
  });
});
