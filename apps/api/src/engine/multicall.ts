// Multicall3 aggregate3 reads: multiplier(), newUIMultiplier(), effectiveAt() for many tokens in one eth_call per batch.
import { decodeFunctionResult, encodeFunctionData, multicall3Abi } from "viem";
import { ethCall, type Rpc } from "./rpc.js";
import type { EngineConfig, Hex, TokenReading } from "./types.js";

interface Call3 {
  target: Hex;
  allowFailure: boolean;
  callData: Hex;
}

export function encodeAggregate3(calls: Call3[]): Hex {
  return encodeFunctionData({ abi: multicall3Abi, functionName: "aggregate3", args: [calls] });
}

export function decodeAggregate3(data: Hex): { success: boolean; returnData: Hex }[] {
  return [...decodeFunctionResult({ abi: multicall3Abi, functionName: "aggregate3", data })];
}

const word = (r: { success: boolean; returnData: Hex }): bigint | null =>
  r.success && r.returnData.length >= 66 ? BigInt(r.returnData.slice(0, 66)) : null;

/** Reads the three multiplier fields of every token at `block`. Batches respect limits aggregate3_max_calls. */
export async function readTokenStates(rpc: Rpc, cfg: EngineConfig, tokens: Hex[], block: bigint): Promise<TokenReading[]> {
  const selectors = [cfg.multiplierSelector, cfg.newUIMultiplierSelector, cfg.effectiveAtSelector];
  const perBatch = Math.max(1, Math.floor(cfg.aggregate3MaxCalls / selectors.length));
  const out: TokenReading[] = [];
  for (let i = 0; i < tokens.length; i += perBatch) {
    const batch = tokens.slice(i, i + perBatch);
    const calls = batch.flatMap((target) => selectors.map((callData) => ({ target, allowFailure: true, callData })));
    const raw = await ethCall(rpc, cfg.multicall3, encodeAggregate3(calls), block);
    if (raw === null) throw new Error(`aggregate3 failed at block ${block}`);
    const results = decodeAggregate3(raw);
    batch.forEach((token, j) => {
      const [m, n, e] = [0, 1, 2].map((k) => {
        const r = results[j * 3 + k];
        return r ? word(r) : null;
      });
      out.push({
        token,
        block,
        multiplier: m === 0n ? null : (m ?? null),
        newUIMultiplier: n ?? null,
        effectiveAt: e ?? null,
      });
    });
  }
  return out;
}
