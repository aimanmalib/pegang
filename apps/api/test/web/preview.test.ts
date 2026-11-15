// The offline preview server (used for browser screenshots) must serve the recorded holder exactly as the engine computes it.
import { describe, expect, it } from "vitest";
import { previewServer } from "../../src/web/preview.js";

describe("preview server", () => {
  it("serves a recorded NVDAc holder with its dividend units and pool gap, offline", async () => {
    const app = await previewServer(null);
    const r = await app.inject("/api/w/0x8e740d5fa742b763cd82159894b9919ed57e4f70");
    expect(r.statusCode).toBe(200);
    const w = r.json();
    expect(w.tokens).toHaveLength(1);
    // balanceOfUI at the distribution block (21031020454) minus before (21019713119), in 8-decimal units.
    expect(w.tokens[0]).toMatchObject({ units: "210.31020454", dividendUnits: "0.11307335", eventsHeld: 1, distributions: 1 });
    expect(Object.values(w.symbols)).toEqual([{ symbol: "NVDAc", name: "NVIDIA Corporation" }]);
    expect(typeof w.prices["0xb20000000000000000000078ee7ce2fe4908108c"].gap).toBe("number");
    const s = (await app.inject("/api/stats")).json();
    expect(s.tokensWithHistory).toBe(3);
  });
});
