import { describe, expect, it } from "vitest";
import { keyActiveCached } from "../../src/miniapp/keys.js";

describe("KeyRegistry check (J2m)", () => {
  it("is active only for state 1 (added) and key type 1 (Ed25519), and reuses answers for the cache time", async () => {
    let calls = 0;
    let t = 1000;
    const data = new Map([["1", { state: 1, keyType: 1 }], ["2", { state: 2, keyType: 1 }], ["3", { state: 1, keyType: 2 }]]);
    const active = keyActiveCached(async (fid) => (calls++, data.get(String(fid)) ?? { state: 0, keyType: 0 }), 60, () => t);
    const k = `0x${"ab".repeat(32)}` as const;
    expect(await active(1, k)).toBe(true);
    expect(await active(2, k)).toBe(false);
    expect(await active(3, k)).toBe(false);
    expect(await active(1, k)).toBe(true);
    expect(calls).toBe(3);
    t += 61;
    await active(1, k);
    expect(calls).toBe(4);
  });
});
