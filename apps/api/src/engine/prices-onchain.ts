// On-chain pool prices (ADR 0055): when GeckoTerminal refuses, the tokens with the largest reserve are priced from their
// own pool in one Multicall3 read: slot0() sqrtPriceX96 for concentrated-liquidity pools, getReserves() for v2 pools.
// Only pools quoted in a configured stable token (counted at 1 USD) are read. No key, no new host: the archive RPC readers.
import { decodeAggregate3, encodeAggregate3 } from "./multicall.js";
import { ethCall, headBlock, type Rpc } from "./rpc.js";
import type { Hex } from "./types.js";

export type PoolKind = "cl" | "v2";

export interface OnchainPriceConfig {
  rpc: Rpc;
  multicall3: Hex;
  /** GeckoTerminal dex id -> pool math. */
  kinds: Record<string, PoolKind>;
  /** Lower-case quote token address -> decimals. */
  quotes: Record<string, { symbol: string; decimals: number }>;
  selectors: { slot0: Hex; getReserves: Hex };
}

export interface PoolRef {
  token: Hex;
  tokenDecimals: number;
  pool: Hex;
  dex: string;
  quote: Hex;
}

const Q96 = 2 ** 96;

/** USD price of `ref.token` from one pool answer, or null when the answer is unusable. */
export function poolPriceUsd(kind: PoolKind, data: Hex, ref: PoolRef, quoteDecimals: number): number | null {
  const tokenIs0 = ref.token.toLowerCase() < ref.quote.toLowerCase();
  const [d0, d1] = tokenIs0 ? [ref.tokenDecimals, quoteDecimals] : [quoteDecimals, ref.tokenDecimals];
  let p0in1: number;
  if (kind === "cl") {
    if (data.length < 66) return null;
    const sqrt = Number(BigInt(data.slice(0, 66))) / Q96;
    p0in1 = sqrt * sqrt * 10 ** (d0 - d1);
  } else {
    if (data.length < 130) return null;
    const r0 = Number(BigInt(data.slice(0, 66))) / 10 ** d0;
    const r1 = Number(BigInt(`0x${data.slice(66, 130)}`)) / 10 ** d1;
    if (r0 <= 0) return null;
    p0in1 = r1 / r0;
  }
  const price = tokenIs0 ? p0in1 : 1 / p0in1;
  return Number.isFinite(price) && price > 0 ? price : null;
}

/** Pools this config can read: known dex math and a stable quote. */
export function readable(cfg: OnchainPriceConfig, ref: PoolRef): boolean {
  return cfg.kinds[ref.dex] !== undefined && cfg.quotes[ref.quote.toLowerCase()] !== undefined;
}

/** Reads every readable pool at the head block in one aggregate3 call. */
export async function readPoolPrices(cfg: OnchainPriceConfig, refs: PoolRef[]): Promise<{ token: Hex; price: number }[]> {
  const usable = refs.filter((r) => readable(cfg, r));
  if (usable.length === 0) return [];
  const calls = usable.map((r) => ({
    target: r.pool,
    allowFailure: true,
    callData: cfg.kinds[r.dex] === "cl" ? cfg.selectors.slot0 : cfg.selectors.getReserves,
  }));
  const head = await headBlock(cfg.rpc);
  const raw = await ethCall(cfg.rpc, cfg.multicall3, encodeAggregate3(calls), head);
  if (raw === null) throw new Error(`aggregate3 pool read failed at block ${head}`);
  const results = decodeAggregate3(raw);
  const out: { token: Hex; price: number }[] = [];
  usable.forEach((r, i) => {
    const res = results[i];
    if (!res?.success) return;
    const price = poolPriceUsd(cfg.kinds[r.dex]!, res.returnData, r, cfg.quotes[r.quote.toLowerCase()]!.decimals);
    if (price !== null) out.push({ token: r.token, price });
  });
  return out;
}
