// One shared RPC queue (PRD 4.4.6, ADR 0031): at most `concurrency` requests in flight. Each request walks an ordered host
// list and moves to the next host as soon as one fails; a full failed round backs off exponentially, up to `retries`
// rounds. Archive reads that fail everywhere report HistoryUnavailableError ("history temporarily unavailable"). A revert
// (RpcCallError) is an answer, not a failure; a host that answers 403/429 (RpcStopError) rests for `host_cooldown_s`.
import { RpcCallError, RpcStopError, type Rpc } from "./rpc.js";

export interface QueueLimits {
  concurrency: number;
  retries: number;
  backoff_base_ms: number;
  backoff_max_ms: number;
  /** Seconds a host that answered HTTP 403/429 is skipped (house rule D11). */
  host_cooldown_s: number;
  /** Per-request time-out for one host, in milliseconds. */
  timeout_ms: number;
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

/** Back-off before the next round over the hosts: base × 2^round, capped. */
const backoff = (round: number, l: QueueLimits) => Math.min(l.backoff_base_ms * 2 ** round, l.backoff_max_ms);

/**
 * One request over an ordered host list (ADR 0031). A host that fails (5xx, time-out, network) passes the request to the next
 * host at once; after a full round fails the queue backs off and starts again, up to `retries` rounds. A host that answers
 * HTTP 403/429 (RpcStopError) rests for `host_cooldown_s` and is skipped meanwhile (house rule D11). A revert
 * (RpcCallError) is an answer and returns at once.
 */
async function across<T>(hosts: Rpc[], method: string, params: unknown[], l: QueueLimits, sleep: Sleep, resting: Map<Rpc, number>, nowMs: () => number): Promise<T> {
  let last: unknown = null;
  for (let round = 0; round < l.retries; round++) {
    let tried = false;
    for (const host of hosts) {
      if ((resting.get(host) ?? 0) > nowMs()) continue;
      tried = true;
      try {
        return await host.request<T>(method, params);
      } catch (e) {
        if (e instanceof RpcCallError) throw e;
        if (e instanceof RpcStopError) resting.set(host, nowMs() + l.host_cooldown_s * 1000);
        last = e;
      }
    }
    if (!tried) break;
    if (round < l.retries - 1) await sleep(backoff(round, l));
  }
  throw last ?? new RpcStopError(`${method}: every host is resting after HTTP 403/429`);
}

export interface QueuedReaders {
  /** Head-block reads: primary, then each fallback host in order, within the same request. */
  head: Rpc;
  /** Archive reads over the archive host list; when every host fails the error is HistoryUnavailableError. */
  archive: Rpc;
}

export interface ReaderOptions {
  /** Hosts for archive reads (state at an old block). Default: primary then fallbacks. */
  archive?: Rpc[];
  nowMs?: () => number;
}

export function queuedReaders(primary: Rpc, fallbacks: Rpc[], l: QueueLimits, sleep: Sleep = realSleep, opts: ReaderOptions = {}): QueuedReaders {
  const run = limiter(l.concurrency);
  const resting = new Map<Rpc, number>();
  const nowMs = opts.nowMs ?? Date.now;
  const headHosts = [primary, ...fallbacks];
  const archiveHosts = opts.archive ?? headHosts;
  const head: Rpc = {
    request<T>(method: string, params: unknown[]) {
      return run(() => across<T>(headHosts, method, params, l, sleep, resting, nowMs));
    },
  };
  const archive: Rpc = {
    request<T>(method: string, params: unknown[]) {
      return run(async () => {
        try {
          return await across<T>(archiveHosts, method, params, l, sleep, resting, nowMs);
        } catch (e) {
          if (e instanceof RpcCallError) throw e;
          throw new HistoryUnavailableError(`${method}: ${e instanceof Error ? e.message : String(e)}`);
        }
      });
    },
  };
  return { head, archive };
}
