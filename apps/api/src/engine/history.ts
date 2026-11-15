// Multiplier history per token (PRD 4.4.2): find the creation block, then every change point, by archive bisection.
// Each change is checked against eth_getLogs (topic0 UIMultiplierUpdated) on a one-block range.
import { changePoints, firstTrue } from "./bisect.js";
import { classifyChange } from "./classify.js";
import { blockTimestamp, readUint, toHex, type Rpc } from "./rpc.js";
import type { EngineConfig, Hex, MultiplierChange } from "./types.js";

export interface ChainReaders {
  /** Archive reads (eth_call, blocks). */
  archive: Rpc;
  /** eth_getLogs host (config/mainnet.json rpc.logs). */
  logs: Rpc;
}

export function multiplierAt(rpc: Rpc, cfg: EngineConfig, token: Hex, block: bigint): Promise<bigint | null> {
  return readUint(rpc, token, cfg.multiplierSelector, block);
}

/** First block where multiplier() answers; null when the token does not exist at `head`. */
export async function findCreationBlock(rpc: Rpc, cfg: EngineConfig, token: Hex, head: bigint): Promise<bigint | null> {
  if ((await multiplierAt(rpc, cfg, token, head)) === null) return null;
  return firstTrue(cfg.historyStartBlock, head, async (b) => (await multiplierAt(rpc, cfg, token, b)) !== null);
}

export async function hasMultiplierLog(logs: Rpc, cfg: EngineConfig, token: Hex, block: bigint): Promise<boolean> {
  const found = await logs.request<unknown[]>("eth_getLogs", [
    { address: token, fromBlock: toHex(block), toBlock: toHex(block), topics: [cfg.uiMultiplierUpdatedTopic] },
  ]);
  return Array.isArray(found) && found.length > 0;
}

/** Change points of multiplier() in (from, to], each with timestamp, class and log check. */
export async function changesBetween(
  readers: ChainReaders,
  cfg: EngineConfig,
  token: Hex,
  from: bigint,
  to: bigint,
): Promise<MultiplierChange[]> {
  const points = await changePoints(from, to, (b) => multiplierAt(readers.archive, cfg, token, b));
  const out: MultiplierChange[] = [];
  for (const p of points) {
    if (p.before === null || p.after === null) throw new Error(`${token}: multiplier missing near block ${p.block}`);
    out.push({
      token,
      block: p.block,
      timestamp: await blockTimestamp(readers.archive, p.block),
      before: p.before,
      after: p.after,
      kind: classifyChange(p.before, p.after, cfg.dividendLikeMaxPct),
      logVerified: await hasMultiplierLog(readers.logs, cfg, token, p.block),
    });
  }
  return out;
}

export interface Bootstrap {
  token: Hex;
  createdBlock: bigint;
  head: bigint;
  changes: MultiplierChange[];
}

/** One-time history for a token, from its creation block to `head`. Null when the token is not live at `head`. */
export async function bootstrapHistory(
  readers: ChainReaders,
  cfg: EngineConfig,
  token: Hex,
  head: bigint,
): Promise<Bootstrap | null> {
  const createdBlock = await findCreationBlock(readers.archive, cfg, token, head);
  if (createdBlock === null) return null;
  const changes = await changesBetween(readers, cfg, token, createdBlock, head);
  return { token, createdBlock, head, changes };
}
