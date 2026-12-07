// Shared RPC queue (PRD 4.4.6, ADR 0031): concurrency cap, host-to-host fallback within a request, 403/429 cooldown,
// back-off between rounds, archive host list and "history unavailable".
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { HistoryUnavailableError, queuedReaders, type QueueLimits } from "../../src/engine/queue.js";
import { RpcCallError, RpcStopError, type Rpc } from "../../src/engine/rpc.js";

const l = loadConfig<{ rpc: QueueLimits }>("limits").rpc;

function host(fail: (n: number) => Error | null, delayMs = 0) {
  let calls = 0;
  let active = 0;
  let peak = 0;
  const rpc: Rpc = {
    async request<T>(): Promise<T> {
      calls += 1;
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, delayMs));
      active -= 1;
      const e = fail(calls);
      if (e) throw e;
      return "0x1" as T;
    },
  };
  return { rpc, calls: () => calls, peak: () => peak };
}

const sleeps: number[] = [];
const sleep = async (ms: number) => {
  sleeps.push(ms);
};

describe("queuedReaders", () => {
  it("never runs more than the configured number of requests at once", async () => {
    const h = host(() => null, 5);
    const q = queuedReaders(h.rpc, [], l, sleep);
    await Promise.all(Array.from({ length: 12 }, () => q.head.request("eth_blockNumber", [])));
    expect(h.peak()).toBe(l.concurrency);
    expect(h.calls()).toBe(12);
  });

  it("retries transient failures with exponential back-off", async () => {
    sleeps.length = 0;
    const h = host((n) => (n < l.retries ? new Error("timeout") : null));
    await expect(queuedReaders(h.rpc, [], l, sleep).archive.request("eth_call", [])).resolves.toBe("0x1");
    expect(sleeps).toEqual(Array.from({ length: l.retries - 1 }, (_, i) => Math.min(l.backoff_base_ms * 2 ** i, l.backoff_max_ms)));
  });

  it("hands a head read to the next host within the same request when one answers 429 (ADR 0031)", async () => {
    sleeps.length = 0;
    const limited = host(() => new RpcStopError("mainnet.base.org answered HTTP 429"));
    const next = host(() => null);
    await expect(queuedReaders(limited.rpc, [next.rpc], l, sleep).head.request("eth_blockNumber", [])).resolves.toBe("0x1");
    expect(limited.calls()).toBe(1);
    expect(next.calls()).toBe(1);
    expect(sleeps).toEqual([]);
  });

  it("moves past a host that fails or times out without waiting for its retries", async () => {
    sleeps.length = 0;
    const down = host(() => new Error("HTTP 502"));
    const slow = host(() => new Error("The operation was aborted due to timeout"));
    const ok = host(() => null);
    await expect(queuedReaders(down.rpc, [slow.rpc, ok.rpc], l, sleep).head.request("eth_blockNumber", [])).resolves.toBe("0x1");
    expect([down.calls(), slow.calls(), ok.calls()]).toEqual([1, 1, 1]);
    expect(sleeps).toEqual([]);
  });

  it("rests a host that answered 403/429 for the cooldown, then asks it again (house rule D11)", async () => {
    let now = 0;
    const limited = host((n) => (n === 1 ? new RpcStopError("429") : null));
    const next = host(() => null);
    const q = queuedReaders(limited.rpc, [next.rpc], l, sleep, { nowMs: () => now });
    await q.head.request("eth_blockNumber", []);
    await q.head.request("eth_blockNumber", []);
    expect([limited.calls(), next.calls()]).toEqual([1, 2]);
    now += l.host_cooldown_s * 1000;
    await q.head.request("eth_blockNumber", []);
    expect([limited.calls(), next.calls()]).toEqual([2, 2]);
  });

  it("backs off between full rounds and fails after `retries` rounds", async () => {
    sleeps.length = 0;
    const a = host(() => new Error("down"));
    const b = host(() => new Error("down"));
    await expect(queuedReaders(a.rpc, [b.rpc], l, sleep).head.request("eth_blockNumber", [])).rejects.toThrow("down");
    expect([a.calls(), b.calls()]).toEqual([l.retries, l.retries]);
    expect(sleeps).toHaveLength(l.retries - 1);
  });

  it("reads archive state from the archive host list and reports history unavailable when all fail", async () => {
    const primary = host(() => null);
    const archiveA = host(() => new Error("down"));
    const archiveB = host(() => null);
    const q = queuedReaders(primary.rpc, [], l, sleep, { archive: [archiveA.rpc, archiveB.rpc] });
    await expect(q.archive.request("eth_call", [])).resolves.toBe("0x1");
    expect([primary.calls(), archiveA.calls(), archiveB.calls()]).toEqual([0, 1, 1]);
    const dead = host(() => new Error("down"));
    await expect(queuedReaders(primary.rpc, [], l, sleep, { archive: [dead.rpc] }).archive.request("eth_call", [])).rejects.toBeInstanceOf(
      HistoryUnavailableError,
    );
  });

  it("passes reverts through without trying another host", async () => {
    const reverting = host(() => new RpcCallError("execution reverted", 3));
    const other = host(() => null);
    await expect(queuedReaders(reverting.rpc, [other.rpc], l, sleep).archive.request("eth_call", [])).rejects.toBeInstanceOf(RpcCallError);
    expect([reverting.calls(), other.calls()]).toEqual([1, 0]);
  });
});
