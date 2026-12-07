// Minimal JSON-RPC client. House rule D11: HTTP 403 or 429 stops calls to that host (RpcStopError); the shared queue
// (queue.ts) rests that host and moves on. `timeoutMs` (limits.json rpc.timeout_ms) bounds one call to one host.
import type { Hex } from "./types.js";

export interface Rpc {
  request<T = unknown>(method: string, params: unknown[]): Promise<T>;
}

export class RpcStopError extends Error {}

export class RpcCallError extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message);
  }
}

export function httpRpc(url: string, fetchFn: typeof fetch = fetch, timeoutMs?: number): Rpc {
  let id = 0;
  return {
    async request<T>(method: string, params: unknown[]): Promise<T> {
      const res = await fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
        ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
      });
      if (res.status === 403 || res.status === 429) throw new RpcStopError(`${new URL(url).host} answered HTTP ${res.status}`);
      if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
      const body = (await res.json()) as { result?: T; error?: { code: number; message: string } };
      if (body.error) throw new RpcCallError(body.error.message, body.error.code);
      return body.result as T;
    },
  };
}

export const toHex = (n: bigint | number): Hex => `0x${BigInt(n).toString(16)}`;

/** eth_call at a block. A revert or an empty answer is `null` (B20 tokens revert before their creation block). */
export async function ethCall(rpc: Rpc, to: Hex, data: Hex, block: bigint): Promise<Hex | null> {
  try {
    const out = await rpc.request<Hex>("eth_call", [{ to, data }, toHex(block)]);
    return !out || out === "0x" ? null : out;
  } catch (e) {
    if (e instanceof RpcCallError) return null;
    throw e;
  }
}

/** A uint256 eth_call result; zero counts as "not present" (token not created yet). */
export async function readUint(rpc: Rpc, to: Hex, data: Hex, block: bigint): Promise<bigint | null> {
  const out = await ethCall(rpc, to, data, block);
  if (out === null) return null;
  const v = BigInt(out.slice(0, 66));
  return v === 0n ? null : v;
}

export async function headBlock(rpc: Rpc): Promise<bigint> {
  return BigInt(await rpc.request<Hex>("eth_blockNumber", []));
}

export async function blockTimestamp(rpc: Rpc, block: bigint): Promise<number> {
  const b = await rpc.request<{ timestamp: Hex } | null>("eth_getBlockByNumber", [toHex(block), false]);
  if (!b) throw new Error(`block ${block} not found`);
  return Number(BigInt(b.timestamp));
}
