import { describe, expect, it } from "vitest";
import { fromRaw, fromWad, isWallet, short } from "../src/format";

describe("web display formatting", () => {
  it("renders 1e18-scale multipliers exactly to the requested places", () => {
    expect(fromWad("1000537939576369481")).toBe("1.000537939");
    expect(fromWad("1558821201905386994", 6)).toBe("1.558821");
    expect(fromWad("1000000000000000000")).toBe("1");
  });
  it("renders raw 8-decimal token amounts without float rounding", () => {
    expect(fromRaw("21019713119")).toBe("210.19713119");
    expect(fromRaw("100000000")).toBe("1");
    expect(fromRaw("18353")).toBe("0.00018353");
  });
  it("accepts only 0x + 40 hex wallet input and shortens for display", () => {
    expect(isWallet(" 0x8e740d5fa742b763cd82159894b9919ed57e4f70 ")).toBe(true);
    expect(isWallet("0x8e740d5fa742b763cd82159894b9919ed57e4f7")).toBe(false);
    expect(isWallet("vitalik.base.eth")).toBe(false);
    expect(short("0x8e740d5fa742b763cd82159894b9919ed57e4f70")).toBe("0x8e74…4f70");
  });
});
