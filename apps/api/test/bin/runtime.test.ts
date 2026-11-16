// Production wiring helpers: JSON log lines carry nested big integers as text, the former on-disk archive cache is
// removed at start, and the engine database is opened read-only (writes fail) once the agent has created it.
import Database from "better-sqlite3";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../../src/engine/db.js";
import { log, removeLegacyApiDb, openEngineReadOnly } from "../../src/bin/runtime.js";

const dirs: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "pegang-runtime-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  vi.restoreAllMocks();
  dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }));
});

describe("runtime helpers", () => {
  it("logs nested big integers as decimal text", () => {
    const out: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s) => (out.push(String(s)), true));
    log("poll", { head: 5n, newChanges: [{ block: 7n, before: 10n ** 18n }] });
    const line = JSON.parse(out[0] ?? "{}") as { event: string; head: string; newChanges: { block: string; before: string }[] };
    expect(line.event).toBe("poll");
    expect(line.head).toBe("5");
    expect(line.newChanges[0]).toEqual({ block: "7", before: "1000000000000000000" });
  });

  it("opens the engine database read-only and refuses writes", async () => {
    const path = join(tempDir(), "pegang.db");
    openDb(path).close();
    const db = await openEngineReadOnly(path, 0);
    expect(() => db.prepare("DELETE FROM tokens").run()).toThrow(/readonly/i);
    db.close();
  });

  it("fails when the engine database never appears", async () => {
    await expect(openEngineReadOnly(join(tempDir(), "missing.db"), 0)).rejects.toThrow();
  });

  it("removes the former on-disk archive cache and its WAL files, and leaves other files alone", () => {
    const dir = tempDir();
    const path = join(dir, "api.db");
    const db = new Database(path);
    db.pragma("journal_mode = WAL");
    db.exec("CREATE TABLE balance_archive (wallet TEXT); INSERT INTO balance_archive VALUES ('0xcc')");
    writeFileSync(join(dir, "sessions.db"), "x");
    db.close();
    expect(removeLegacyApiDb(path).length).toBeGreaterThan(0);
    expect(readdirSync(dir).filter((f) => f.startsWith("api.db"))).toEqual([]);
    expect(existsSync(join(dir, "sessions.db"))).toBe(true);
    expect(removeLegacyApiDb(path)).toEqual([]);
  });
});
