import { keccak256, stringToHex } from "viem";
import { describe, expect, it } from "vitest";
import { canonicalJson, noticeDoc } from "../../src/agent/notice.js";
import { A } from "./fixture.js";

describe("canonical notice document", () => {
  it("sorts keys at every level, drops undefined and writes no whitespace", () => {
    expect(canonicalJson({ b: 1, a: { d: null, c: "x" }, e: undefined, f: [{ z: 1, y: 2 }] })).toBe('{"a":{"c":"x","d":null},"b":1,"f":[{"y":2,"z":1}]}');
  });

  it("is byte-stable for a frozen event and dataHash is keccak256 of exactly those bytes", () => {
    const d = noticeDoc({ kind: 3, token: "0x00000000000000000000000000000000000000A1", symbol: "NVDAc", ref: "52041960", before: "1000000000000000000", after: "1000400000000000000", block: "52041960", timestamp: 1765000000, source: "chain" });
    expect(d.body).toBe(
      '{"after":"1000400000000000000","before":"1000000000000000000","block":"52041960","kind":"3","ref":"52041960","source":"chain","symbol":"NVDAc","timestamp":"1765000000","token":"0x00000000000000000000000000000000000000a1","version":"1"}',
    );
    expect(d.dataHash).toBe(keccak256(stringToHex(d.body)));
  });

  it("any field change changes the hash", () => {
    const e = { kind: 1 as const, token: A, symbol: "AAPLc", ref: "minted", before: null, after: "AAPLc", block: "10", timestamp: 1, source: "chain" as const };
    expect(noticeDoc(e).dataHash).not.toBe(noticeDoc({ ...e, block: "11" }).dataHash);
  });
});
