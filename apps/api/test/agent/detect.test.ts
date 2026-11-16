import { describe, expect, it } from "vitest";
import { detect, scheduledOf, snapshotOf, type TokenNow } from "../../src/agent/detect.js";
import { A, WAD, change } from "./fixture.js";

const NOW = 2_000_000_000;
const now = (over: Partial<TokenNow> = {}): TokenNow => ({
  token: A,
  symbol: "NVDAc",
  createdBlock: "10",
  multiplier: WAD.toString(),
  newUIMultiplier: WAD.toString(),
  effectiveAt: "0",
  readBlock: "100",
  readAt: "2033-05-18T03:33:20.000Z",
  pausedFeatures: null,
  syncedAt: "2033-05-18T03:30:00.000Z",
  changes: [],
  ...over,
});

describe("detect", () => {
  it("is silent when nothing changed", () => {
    const t = now();
    expect(detect(snapshotOf(t, NOW), t, NOW)).toEqual([]);
  });

  it("kind 1 for a token new since the seed, with its creation block", () => {
    const ev = detect(null, now(), NOW);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ kind: 1, ref: "minted", block: "10", after: "NVDAc" });
  });

  it("a token known at the seed without a reading gets no notice when its first reading arrives", () => {
    const placeholder = snapshotOf(now({ readBlock: null, multiplier: null, createdBlock: null }), NOW);
    expect(placeholder.baseline).toBe(false);
    expect(detect(placeholder, now({ changes: [change(A, 50n, WAD, WAD + 1n)] }), NOW)).toEqual([]);
  });

  it("a token that appeared after the seed without a reading gets kind 1 at its first reading, not history as kind 3", () => {
    const placeholder = snapshotOf(now({ readBlock: null, multiplier: null }), NOW, "0", true);
    const ev = detect(placeholder, now({ changes: [change(A, 50n, WAD, WAD + 1n)] }), NOW);
    expect(ev.map((e) => e.kind)).toEqual([1]);
  });

  it("kind 3 for each new multiplier change, with the exact block and timestamp", () => {
    const prev = snapshotOf(now(), NOW);
    const c = change(A, 120n, WAD, WAD + 5n);
    const ev = detect(prev, now({ multiplier: (WAD + 5n).toString(), changes: [c] }), NOW);
    expect(ev).toEqual([{ kind: 3, token: A, symbol: "NVDAc", ref: "120", before: WAD.toString(), after: (WAD + 5n).toString(), block: "120", timestamp: c.timestamp, source: "chain" }]);
  });

  it("kind 2 when a pending update appears, and again when its terms change", () => {
    const prev = snapshotOf(now(), NOW);
    const pend = now({ newUIMultiplier: (WAD * 2n).toString(), effectiveAt: String(NOW + 3600) });
    const ev = detect(prev, pend, NOW);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ kind: 2, before: WAD.toString(), after: (WAD * 2n).toString(), effectiveAt: String(NOW + 3600), block: "100" });
    expect(detect(snapshotOf(pend, NOW), pend, NOW)).toEqual([]);
    const moved = now({ newUIMultiplier: (WAD * 2n).toString(), effectiveAt: String(NOW + 7200) });
    expect(detect(snapshotOf(pend, NOW), moved, NOW).map((e) => e.kind)).toEqual([2]);
  });

  it("kind 4 when a pending update disappears without a change; kind 3 (not 4) when it took effect", () => {
    const pend = now({ newUIMultiplier: (WAD * 2n).toString(), effectiveAt: String(NOW + 3600) });
    const prev = snapshotOf(pend, NOW);
    const gone = detect(prev, now(), NOW);
    expect(gone.map((e) => e.kind)).toEqual([4]);
    expect(gone[0]).toMatchObject({ before: (WAD * 2n).toString(), after: WAD.toString() });
    const later = NOW + 4000;
    const applied = now({ multiplier: (WAD * 2n).toString(), newUIMultiplier: (WAD * 2n).toString(), effectiveAt: String(NOW + 3600), changes: [change(A, 130n, WAD, WAD * 2n)] });
    expect(detect(prev, applied, later).map((e) => e.kind)).toEqual([3]);
  });

  it("kind 5 when paused_features changes, from the Coinbase API", () => {
    const prev = snapshotOf(now(), NOW);
    const ev = detect(prev, now({ pausedFeatures: "transfer" }), NOW);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ kind: 5, before: null, after: "transfer", block: null, source: "coinbase_api" });
  });

  it("scheduledOf keeps an update whatever its time, and ignores an equal new multiplier", () => {
    expect(scheduledOf({ multiplier: "1", newUIMultiplier: "2", effectiveAt: String(NOW - 10) })).toEqual({ newMultiplier: "2", effectiveAt: String(NOW - 10) });
    expect(scheduledOf({ multiplier: "1", newUIMultiplier: "1", effectiveAt: String(NOW + 1) })).toBeNull();
    expect(scheduledOf({ multiplier: "1", newUIMultiplier: null, effectiveAt: null })).toBeNull();
  });

  it("no kind 4 when the reading was taken before the effective time and the cycle runs after it", () => {
    const T = NOW + 100;
    const pend = now({ newUIMultiplier: (WAD * 2n).toString(), effectiveAt: String(T) });
    const prev = snapshotOf(pend, NOW);
    const stale = now({ newUIMultiplier: (WAD * 2n).toString(), effectiveAt: String(T), readAt: new Date((T - 2) * 1000).toISOString() });
    expect(detect(prev, stale, T + 1)).toEqual([]);
    expect(snapshotOf(stale, T + 1).pending).toEqual({ newMultiplier: (WAD * 2n).toString(), effectiveAt: String(T) });
  });

  it("no kind 4 when the effective time passed with no change yet; kind 3 once the change arrives", () => {
    const T = NOW - 50;
    const pend = now({ newUIMultiplier: (WAD * 2n).toString(), effectiveAt: String(T) });
    const prev = { ...snapshotOf(pend, NOW), pending: { newMultiplier: (WAD * 2n).toString(), effectiveAt: String(T) } };
    expect(detect(prev, pend, NOW + 500)).toEqual([]);
    const cleared = now({ newUIMultiplier: null, effectiveAt: null });
    expect(detect(prev, cleared, NOW + 500)).toEqual([]);
    const applied = now({ multiplier: (WAD * 2n).toString(), newUIMultiplier: (WAD * 2n).toString(), effectiveAt: String(T), changes: [change(A, 130n, WAD, WAD * 2n)] });
    expect(detect(prev, applied, NOW + 500).map((e) => e.kind)).toEqual([3]);
  });

  it("only kind 2 (no kind 4) when new terms replace the old ones before the old time", () => {
    const prev = snapshotOf(now({ newUIMultiplier: (WAD * 2n).toString(), effectiveAt: String(NOW + 3600) }), NOW);
    const replaced = now({ newUIMultiplier: (WAD * 3n).toString(), effectiveAt: String(NOW + 7200) });
    expect(detect(prev, replaced, NOW).map((e) => e.kind)).toEqual([2]);
  });

  it("no kind 2 or 4 when the reading has no time of its own", () => {
    const prev = snapshotOf(now({ newUIMultiplier: (WAD * 2n).toString(), effectiveAt: String(NOW + 3600) }), NOW);
    expect(detect(prev, now({ readAt: null }), NOW)).toEqual([]);
  });
});
