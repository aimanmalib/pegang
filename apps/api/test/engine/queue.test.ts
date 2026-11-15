// Shared RPC queue (PRD 4.4.6): concurrency cap, exponential back-off, head fallback, archive "history unavailable".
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

  it("moves head reads to the fallback after the primary fails every retry", async () => {
    const primary = host(() => new Error("down"));
    const fallback = host(() => null);
    await expect(queuedReaders(primary.rpc, [fallback.rpc], l, sleep).head.request("eth_blockNumber", [])).resolves.toBe("0x1");
    expect(primary.calls()).toBe(l.retries);
    expect(fallback.calls()).toBe(1);
  });

  it("reports archive failure as history unavailable, without fallback", async () => {
    const primary = host(() => new Error("down"));
    const fallback = host(() => null);
    await expect(queuedReaders(primary.rpc, [fallback.rpc], l, sleep).archive.request("eth_call", [])).rejects.toBeInstanceOf(
      HistoryUnavailableError,
    );
    expect(fallback.calls()).toBe(0);
  });

  it("does not retry a 403/429 host and passes reverts through", async () => {
    const stopped = host(() => new RpcStopError("429"));
    const fallback = host(() => null);
    await queuedReaders(stopped.rpc, [fallback.rpc], l, sleep).head.request("eth_blockNumber", []);
    expect(stopped.calls()).toBe(1);
    const reverting = host(() => new RpcCallError("execution reverted", 3));
    await expect(queuedReaders(reverting.rpc, [], l, sleep).archive.request("eth_call", [])).rejects.toBeInstanceOf(RpcCallError);
    expect(reverting.calls()).toBe(1);
  });
});
