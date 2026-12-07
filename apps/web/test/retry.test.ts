// Wallet page retry delay (ADR 0031): exponential from base_ms, never shorter than Retry-After, never longer than max_ms.
import { describe, expect, it } from "vitest";
import { retryDelay } from "../src/api";

const policy = { base_ms: 1000, max_ms: 6000 };

describe("retryDelay", () => {
  it("doubles from base_ms and stops at max_ms", () => {
    expect([0, 1, 2, 3].map((i) => retryDelay(policy, i))).toEqual([1000, 2000, 4000, 6000]);
  });

  it("waits at least the Retry-After seconds the API sent", () => {
    expect(retryDelay(policy, 0, 3)).toBe(3000);
    expect(retryDelay(policy, 0, 60)).toBe(6000);
  });
});
