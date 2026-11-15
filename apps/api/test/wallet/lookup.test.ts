// Wallet lookup limits (PRD 4.4.6): per-IP lookups per minute and a per-wallet cache, both from limits.json.
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import type { Hex } from "../../src/engine/types.js";
import { walletLookup, type LookupLimits } from "../../src/wallet/lookup.js";

const limits = loadConfig<{ lookup: LookupLimits }>("limits").lookup;
const W = "0x00000000000000000000000000000000000000aa" as Hex;
const wallet = (i: number) => `0x${i.toString(16).padStart(40, "0")}` as Hex;

function setup() {
  let now = 1_000_000;
  let computed = 0;
  const lookup = walletLookup(limits, async (w) => ({ w, n: ++computed }), () => now);
  return { lookup, advance: (ms: number) => (now += ms), computed: () => computed };
}

describe("walletLookup", () => {
  it("allows the configured lookups per IP per minute, then limits that IP only", async () => {
    const s = setup();
    for (let i = 0; i < limits.per_ip_per_minute; i++) expect((await s.lookup("1.1.1.1", wallet(i))).status).toBe("ok");
    const over = await s.lookup("1.1.1.1", wallet(999));
    expect(over).toEqual({ status: "limited", retryAfterS: 60 });
    expect((await s.lookup("2.2.2.2", wallet(999))).status).toBe("ok");
    s.advance(60_000);
    expect((await s.lookup("1.1.1.1", wallet(999))).status).toBe("ok");
  });

  it("computes a wallet once per cache window", async () => {
    const s = setup();
    expect(await s.lookup("a", W)).toMatchObject({ status: "ok", cached: false });
    expect(await s.lookup("b", W.toUpperCase().replace("0X", "0x") as Hex)).toMatchObject({ status: "ok", cached: true });
    s.advance(limits.cache_s * 1000);
    expect(await s.lookup("a", W)).toMatchObject({ status: "ok", cached: false });
    expect(s.computed()).toBe(2);
  });

  it("does not cache a failed computation", async () => {
    let n = 0;
    const lookup = walletLookup(limits, async () => {
      if (++n === 1) throw new Error("rpc down");
      return n;
    });
    await expect(lookup("a", W)).rejects.toThrow("rpc down");
    expect(await lookup("a", W)).toMatchObject({ status: "ok", value: 2, cached: false });
  });
});
