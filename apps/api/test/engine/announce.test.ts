// A scheduled multiplier change (SNDKc 1 -> 8) takes effect with no log in its own block: the engine must find the log
// that announced the schedule, 127,972 blocks earlier (ADR 0054). Values are the recorded chain answers in
// evidence/fixtures/sndkc-announce.json.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { recheckLogs } from "../../src/engine/cycle.js";
import { changesFor, changesToRecheck, insertChanges, openDb } from "../../src/engine/db.js";
import { decodeUiLog, matchMultiplierLog, type ChainReaders } from "../../src/engine/history.js";
import { loadEngineSettings } from "../../src/engine/index.js";
import type { EngineConfig, Hex } from "../../src/engine/types.js";

interface Fixture {
  token: Hex;
  change: { block: number; timestamp: number; before: string; after: string };
  schedule: { block: number; newUIMultiplier: Hex; effectiveAt: Hex }[];
  logs: Record<string, { topics: string[]; data: string }[]>;
}
const fx = JSON.parse(readFileSync(fileURLToPath(new URL("../../../../evidence/fixtures/sndkc-announce.json", import.meta.url)), "utf8")) as Fixture;
const { cfg } = loadEngineSettings();
const change = { block: BigInt(fx.change.block), timestamp: fx.change.timestamp, after: BigInt(fx.change.after) };

/** Archive answers as a step function between recorded blocks; a read outside them throws, so no value is invented. */
function readers(): ChainReaders & { logBlocks: bigint[] } {
  const logBlocks: bigint[] = [];
  const rows = [...fx.schedule].sort((a, b) => a.block - b.block);
  const archive = {
    async request<T>(method: string, params: unknown[]): Promise<T> {
      const [{ data }, tag] = params as [{ data: string }, string];
      const b = Number(BigInt(tag));
      const row = rows.filter((r) => r.block <= b).at(-1);
      const next = rows.find((r) => r.block > b);
      const field = data === cfg.newUIMultiplierSelector ? "newUIMultiplier" : data === cfg.effectiveAtSelector ? "effectiveAt" : null;
      if (method !== "eth_call" || !field || !row || (!next && b !== row.block)) throw new Error(`not recorded: ${method} ${data} at ${b}`);
      if (next && row.block !== b && row[field] !== next[field] && next.block - row.block > 1) {
        // Between two different recorded answers only the exact neighbours are known.
        throw new Error(`not recorded: ${data} at ${b}`);
      }
      return row[field] as T;
    },
  };
  const logs = {
    async request<T>(_m: string, params: unknown[]): Promise<T> {
      const q = params[0] as { fromBlock: string; toBlock: string; topics: string[] };
      expect(q.fromBlock).toBe(q.toBlock);
      logBlocks.push(BigInt(q.fromBlock));
      const got = fx.logs[BigInt(q.fromBlock).toString()];
      if (!got) throw new Error(`not recorded: logs at ${BigInt(q.fromBlock)}`);
      return got.filter((l) => l.topics[0] === q.topics[0]) as T;
    },
  };
  return { archive, logs, logBlocks };
}

describe("scheduled multiplier change: announcement log", () => {
  it("decodes newUIMultiplier and effectiveAt from the recorded log", () => {
    expect(decodeUiLog(fx.logs["59674150"]![0]!.data)).toEqual({ newUIMultiplier: 8_000_000_000_000_000_000n, effectiveAt: 1795150800n });
    expect(decodeUiLog("0x1234")).toBeNull();
  });

  it("matches SNDKc at block 59802122 to the log at block 59674150", async () => {
    const r = readers();
    expect(await matchMultiplierLog(r, cfg, fx.token, change)).toEqual({ logVerified: true, announcedBlock: 59_674_150n });
    expect(r.logBlocks).toEqual([59_802_122n, 59_674_150n]);
  });

  it("does not match when the log announces another multiplier", async () => {
    expect(await matchMultiplierLog(readers(), cfg, fx.token, { ...change, after: 2_000_000_000_000_000_000n })).toEqual({ logVerified: false, announcedBlock: null });
  });

  it("does not match a log with another effectiveAt", async () => {
    const r = readers();
    const real = r.logs.request.bind(r.logs);
    r.logs.request = async <T,>(m: string, p: unknown[]) =>
      ((await real<{ topics: string[]; data: string }[]>(m, p)).map((l) => ({ ...l, data: l.data.replace(/6affd3d0$/, "6affd3d1") })) as T);
    expect((await matchMultiplierLog(r, cfg, fx.token, change)).logVerified).toBe(false);
  });

  it("the search range comes from config: a lookback shorter than the 127,972-block lead finds nothing", async () => {
    const short: EngineConfig = { ...cfg, announceLookbackBlocks: 100_000n };
    expect(cfg.announceLookbackBlocks).toBeGreaterThan(change.block - 59_674_150n);
    const r = readers();
    // The search stops at the lowest block it may read (59,702,122), which carries no UIMultiplierUpdated log.
    r.logs = { request: async <T,>(_m: string, p: unknown[]) => (fx.logs[BigInt((p[0] as { fromBlock: string }).fromBlock).toString()] ?? []) as T };
    expect(await matchMultiplierLog(r, short, fx.token, change)).toEqual({ logVerified: false, announcedBlock: null });
  });

  it("rechecks a stored unverified row once and stores the announcement block", async () => {
    const db = openDb(":memory:");
    insertChanges(db, [{ token: fx.token, block: change.block, timestamp: change.timestamp, before: BigInt(fx.change.before), after: change.after, kind: "ratio", logVerified: false }]);
    db.prepare("DELETE FROM change_log_match").run(); // as stored before ADR 0054
    expect(await recheckLogs(db, readers(), cfg, 3)).toEqual({ rechecked: 1, failed: 0 });
    expect(changesFor(db, fx.token)[0]).toMatchObject({ logVerified: true, announcedBlock: 59_674_150n });
    expect(await recheckLogs(db, readers(), cfg, 3)).toEqual({ rechecked: 0, failed: 0 });
  });

  it("a refused older row (HTTP 403) does not stop the recheck of the next one and stays due for a later poll", async () => {
    const db = openDb(":memory:");
    const OLD = "0xb2000000000000000000002d0ba3164cc74f58b7" as Hex; // GOOGLc, block 51310619: the logs host answered 403 (9 Dec 2026)
    insertChanges(db, [
      { token: OLD, block: 51_310_619n, timestamp: 1, before: 10n ** 18n, after: 10n ** 18n + 1n, kind: "distribution", logVerified: false },
      { token: fx.token, block: change.block, timestamp: change.timestamp, before: BigInt(fx.change.before), after: change.after, kind: "ratio", logVerified: false },
    ]);
    db.prepare("DELETE FROM change_log_match").run();
    const r = readers();
    const real = r.logs.request.bind(r.logs);
    let refused = 0;
    r.logs.request = async <T,>(m: string, p: unknown[]) => {
      if ((p[0] as { address: string }).address === OLD) {
        refused += 1;
        throw new Error("base-rpc.publicnode.com answered HTTP 403");
      }
      return real<T>(m, p);
    };
    expect(await recheckLogs(db, r, cfg, 3)).toEqual({ rechecked: 2, failed: 1 });
    expect(changesFor(db, fx.token)[0]).toMatchObject({ logVerified: true, announcedBlock: 59_674_150n });
    expect(changesFor(db, OLD)[0]).toMatchObject({ logVerified: false, announcedBlock: null });
    expect(changesToRecheck(db, 3).map((c) => c.token)).toEqual([OLD]);
    expect(await recheckLogs(db, r, cfg, 3)).toEqual({ rechecked: 1, failed: 1 });
    expect(refused).toBe(2);
  });

  it("opens a database from before ADR 0054: the old row is due for a recheck, and old-layout inserts still work (rollback)", () => {
    const dir = mkdtempSync(join(tmpdir(), "pegang-announce-"));
    try {
      const path = join(dir, "old.db");
      const old = new Database(path);
      old.exec(`CREATE TABLE multiplier_changes (address TEXT NOT NULL, block TEXT NOT NULL, timestamp INTEGER NOT NULL, before TEXT NOT NULL,
        after TEXT NOT NULL, kind TEXT NOT NULL, log_verified INTEGER NOT NULL, PRIMARY KEY (address, block))`);
      old.prepare("INSERT INTO multiplier_changes VALUES (?, ?, ?, ?, ?, ?, ?)").run(fx.token, "59802122", 1795150800, fx.change.before, fx.change.after, "ratio", 0);
      old.close();
      const db = openDb(path);
      expect(changesFor(db, fx.token)[0]).toMatchObject({ logVerified: false, announcedBlock: null });
      expect(changesToRecheck(db, 3).map((c) => c.block)).toEqual([change.block]);
      // The previous image inserts seven positional values; the table layout must still accept that.
      db.prepare("INSERT INTO multiplier_changes VALUES (?, ?, ?, ?, ?, ?, ?)").run(fx.token, "1", 1, "1", "2", "ratio", 1);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
