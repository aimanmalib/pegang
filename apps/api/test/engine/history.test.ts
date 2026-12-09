// The engine must reproduce the three recorded vectors exactly from recorded archive answers only (PRD 2.2, 4.4.2).
import { describe, expect, it } from "vitest";
import { bootstrapHistory } from "../../src/engine/history.js";
import { loadEngineSettings } from "../../src/engine/index.js";
import { loadSpike, loadVectors, recordedArchive, recordedLogs, type SpikeFixture } from "./recorded.js";

const { cfg } = loadEngineSettings();
const vectors = loadVectors();
const head = BigInt(vectors.latestBlock);
const run = (fx: SpikeFixture, address: `0x${string}`) =>
  bootstrapHistory({ archive: recordedArchive(fx, head), logs: recordedLogs(fx) }, cfg, address, head);

describe("multiplier history from recorded archive reads", () => {
  it("has three recorded vectors", () => expect(vectors.vectors).toHaveLength(3));

  for (const v of vectors.vectors) {
    it(`${v.symbol}: creation block and change block are exact`, async () => {
      const b = await run(loadSpike(), v.address);
      expect(b?.createdBlock).toBe(BigInt(v.firstBlock));
      expect(b?.changes.map((c) => c.block)).toEqual(v.changes.map((c) => BigInt(c.block)));
      const [c, want] = [b!.changes[0]!, v.changes[0]!];
      expect(c.before).toBe(BigInt(want.before));
      expect(c.after).toBe(BigInt(want.after));
      expect(new Date(c.timestamp * 1000).toISOString()).toBe(want.timestamp);
      expect(c.logVerified).toBe(true);
    });
  }

  it("classifies the small increases as distributions and the large one as a ratio change", async () => {
    const kinds = Object.fromEntries(
      await Promise.all(vectors.vectors.map(async (v) => [v.symbol, (await run(loadSpike(), v.address))!.changes[0]!.kind])),
    );
    expect(kinds).toEqual({ NVDAc: "distribution", SANc: "distribution", PMc: "ratio" });
  });

  it("sabotage: one changed recorded value moves or breaks the vector", async () => {
    const v = vectors.vectors[0]!;
    const fx = loadSpike();
    const target = `0x${v.changes[0]!.block.toString(16)}`;
    const word = `0x${BigInt(v.changes[0]!.before).toString(16).padStart(64, "0")}`;
    const tampered = fx.archive.calls.filter(
      (c) => c.method === "eth_call" && c.params[1] === target && (c.params[0] as { data: string }).data === cfg.multiplierSelector,
    );
    expect(tampered.length).toBeGreaterThan(0);
    tampered.forEach((c) => (c.result = word));
    const found = await run(fx, v.address).then(
      (b) => b?.changes[0]?.block,
      () => "error",
    );
    expect(found).not.toBe(BigInt(v.changes[0]!.block));
  });

  it("records the change block itself as the announcement block of an immediate change", async () => {
    const b = await run(loadSpike(), vectors.vectors[0]!.address);
    expect(b?.changes[0]?.announcedBlock).toBe(b?.changes[0]?.block);
  });

  it("marks a change without a UIMultiplierUpdated log as unverified", async () => {
    const fx = loadSpike();
    for (const c of fx.logs.calls) c.result = (c.result as { topics: string[] }[]).filter((l) => l.topics[0] !== cfg.uiMultiplierUpdatedTopic);
    // The spike did not record the schedule getters; answer them as "no schedule" (zero), as NVDAc held before its change.
    const recorded = recordedArchive(fx, head);
    const schedule = new Set<string>([cfg.newUIMultiplierSelector, cfg.effectiveAtSelector]);
    const archive = {
      request: <T,>(method: string, params: unknown[]): Promise<T> =>
        method === "eth_call" && schedule.has((params[0] as { data: string }).data) ? Promise.resolve(`0x${"0".repeat(64)}` as T) : recorded.request<T>(method, params),
    };
    const b = await bootstrapHistory({ archive, logs: recordedLogs(fx) }, cfg, vectors.vectors[0]!.address, head);
    expect(b?.changes[0]?.logVerified).toBe(false);
    expect(b?.changes[0]?.announcedBlock).toBeNull();
  });
});
