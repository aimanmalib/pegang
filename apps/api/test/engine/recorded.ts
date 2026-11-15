// Offline chain built only from the recorded spike answers (evidence/fixtures/rpc-spike.json).
// An unrecorded block is answered only when the recorded neighbours on both sides agree (a step function between
// bisection probes); otherwise the fake throws, so a test can never pass on an invented value.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { RpcCallError, type Rpc } from "../../src/engine/rpc.js";

const evidence = (p: string) => fileURLToPath(new URL(`../../../../evidence/${p}`, import.meta.url));

export interface RecordedCall {
  method: string;
  params: unknown[];
  result?: unknown;
  error?: { code: number; message: string };
}
export interface SpikeFixture {
  archive: { calls: RecordedCall[] };
  logs: { calls: RecordedCall[] };
}
export interface Vector {
  symbol: string;
  address: `0x${string}`;
  firstBlock: number;
  initialMultiplier: string;
  currentMultiplier: string;
  changes: { block: number; timestamp: string; before: string; after: string }[];
}
export interface Vectors {
  latestBlock: number;
  coinbase: { records: number; withFirstMintDate: number; withNavPrice: number };
  multiplierNotOne: { symbol: string; multiplier: string }[];
  vectors: Vector[];
}

export const loadSpike = (): SpikeFixture => JSON.parse(readFileSync(evidence("fixtures/rpc-spike.json"), "utf8")) as SpikeFixture;
export const loadVectors = (): Vectors => JSON.parse(readFileSync(evidence("vectors.json"), "utf8")) as Vectors;
export const loadCoinbase = (): { tokens: Record<string, unknown>[] } =>
  JSON.parse(readFileSync(evidence("fixtures/coinbase-tokens.json"), "utf8")) as { tokens: Record<string, unknown>[] };

type Answer = { block: bigint; call: RecordedCall };

export function recordedArchive(fx: SpikeFixture, head: bigint): Rpc & { reads: () => number } {
  const series = new Map<string, Answer[]>();
  const blocks = new Map<string, unknown>();
  for (const c of fx.archive.calls) {
    if (c.method === "eth_call") {
      const [{ to, data }, block] = c.params as [{ to: string; data: string }, string];
      const key = `${to.toLowerCase()}|${data}`;
      const list = series.get(key) ?? [];
      list.push({ block: BigInt(block), call: c });
      series.set(key, list);
    }
    if (c.method === "eth_getBlockByNumber") blocks.set(String(c.params[0]), c.result);
  }
  for (const list of series.values()) list.sort((a, b) => (a.block < b.block ? -1 : a.block > b.block ? 1 : 0));
  // A revert and an empty answer both mean "token not created yet" to the engine.
  const absent = (c: RecordedCall) => Boolean(c.error) || /^0x0*$/.test(String(c.result));
  const same = (a: RecordedCall, b: RecordedCall) => (absent(a) && absent(b)) || (!absent(a) && a.result === b.result);
  const answer = (c: RecordedCall) => {
    if (c.error) throw new RpcCallError(c.error.message, c.error.code);
    return c.result;
  };
  let reads = 0;
  return {
    reads: () => reads,
    async request<T>(method: string, params: unknown[]): Promise<T> {
      if (method === "eth_blockNumber") return `0x${head.toString(16)}` as T;
      if (method === "eth_getBlockByNumber") {
        if (!blocks.has(String(params[0]))) throw new Error(`not recorded: block ${String(params[0])}`);
        return blocks.get(String(params[0])) as T;
      }
      if (method !== "eth_call") throw new Error(`not recorded: ${method}`);
      reads += 1;
      const [{ to, data }, tag] = params as [{ to: string; data: string }, string];
      const block = BigInt(tag);
      const list = series.get(`${to.toLowerCase()}|${data}`) ?? [];
      const exact = list.find((a) => a.block === block);
      if (exact) return answer(exact.call) as T;
      const below = list.filter((a) => a.block < block).at(-1);
      const above = list.find((a) => a.block > block);
      if (below && above && same(below.call, above.call)) return answer(below.call) as T;
      // Below the lowest probe the token cannot exist if it did not exist at that probe.
      if (!below && above && absent(above.call)) return answer(above.call) as T;
      throw new Error(`not recorded: ${to} ${data} at ${block}`);
    },
  };
}

export function recordedLogs(fx: SpikeFixture): Rpc {
  return {
    async request<T>(method: string, params: unknown[]): Promise<T> {
      if (method !== "eth_getLogs") throw new Error(`not recorded: ${method}`);
      const q = params[0] as { address: string; fromBlock: string; toBlock: string; topics?: string[] };
      const hit = fx.logs.calls.find((c) => {
        const r = c.params[0] as { address: string; fromBlock: string; toBlock: string };
        return (
          r.address.toLowerCase() === q.address.toLowerCase() &&
          BigInt(r.fromBlock) <= BigInt(q.fromBlock) &&
          BigInt(r.toBlock) >= BigInt(q.toBlock)
        );
      });
      if (!hit) throw new Error(`not recorded: logs ${q.address} ${q.fromBlock}-${q.toBlock}`);
      const topic0 = q.topics?.[0];
      const logs = (hit.result as { topics: string[]; blockNumber?: string }[]).filter((l) => !topic0 || l.topics[0] === topic0);
      return logs as T;
    },
  };
}

export interface RecordedHolder {
  symbol: string;
  token: `0x${string}`;
  holder: `0x${string}`;
  block: number;
  before: string;
  after: string;
  raw: string;
  balanceOfUIBefore: string;
  balanceOfUIAt: string;
}
export interface PositionsFixture {
  measuredAt: string;
  holders: RecordedHolder[];
  geckoTerminalMulti: { url: string; status: number; body: unknown };
}
/** Real holders around each vector block and one GeckoTerminal answer (scripts/spike/record-positions.mjs). */
export const loadPositions = (): PositionsFixture =>
  JSON.parse(readFileSync(evidence("fixtures/positions.json"), "utf8")) as PositionsFixture;
