// One shared RPC queue (PRD 4.4.6): at most `concurrency` requests in flight, exponential back-off on transient
// failures, and after `retries` failed attempts head reads move to the fallback hosts while archive reads report
// HistoryUnavailableError ("history temporarily unavailable"). A revert (RpcCallError) is an answer, not a failure;
// a 403/429 (RpcStopError) is never retried on that host (house rule D11).
import { RpcCallError, RpcStopError, type Rpc } from "./rpc.js";

export interface QueueLimits {
  concurrency: number;
  retries: number;
  backoff_base_ms: number;
  backoff_max_ms: number;
}

export class HistoryUnavailableError extends Error {
  readonly i18nKey = "position.historyUnavailable";
}

export type Sleep = (ms: number) => Promise<void>;
const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Counting semaphore shared by every reader built on it. */
export function limiter(concurrency: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (task) => {
    if (active >= concurrency) await new Promise<void>((r) => waiting.push(r));
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      waiting.shift()?.();
    }
  };
}

const final = (e: unknown) => e instanceof RpcCallError || e instanceof RpcStopError;

/** Retries `rpc` with exponential back-off; throws the last error after `retries` attempts. */
async function attempt<T>(rpc: Rpc, method: string, params: unknown[], l: QueueLimits, sleep: Sleep): Promise<T> {
  let last: unknown;
  for (let i = 0; i < l.retries; i++) {
    try {
      return await rpc.request<T>(method, params);
    } catch (e) {
      if (final(e)) throw e;
      last = e;
      if (i < l.retries - 1) await sleep(Math.min(l.backoff_base_ms * 2 ** i, l.backoff_max_ms));
    }
  }
  throw last;
}

export interface QueuedReaders {
  /** Head-block reads: primary, then each fallback host in order. */
  head: Rpc;
  /** Archive reads: primary only; exhausted retries become HistoryUnavailableError. */
  archive: Rpc;
}

export function queuedReaders(primary: Rpc, fallbacks: Rpc[], l: QueueLimits, sleep: Sleep = realSleep): QueuedReaders {
  const run = limiter(l.concurrency);
  const head: Rpc = {
    request<T>(method: string, params: unknown[]) {
      return run(async () => {
        let last: unknown;
        for (const host of [primary, ...fallbacks]) {
          try {
            return await attempt<T>(host, method, params, l, sleep);
          } catch (e) {
            if (e instanceof RpcCallError) throw e;
            last = e;
          }
        }
        throw last;
      });
    },
  };
  const archive: Rpc = {
    request<T>(method: string, params: unknown[]) {
      return run(async () => {
        try {
          return await attempt<T>(primary, method, params, l, sleep);
        } catch (e) {
          if (e instanceof RpcCallError) throw e;
          throw new HistoryUnavailableError(`${method}: ${e instanceof Error ? e.message : String(e)}`);
        }
      });
    },
  };
  return { head, archive };
}
