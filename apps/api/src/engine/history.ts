// Multiplier history per token (PRD 4.4.2): find the creation block, then every change point, by archive bisection.
// Each change is matched to its UIMultiplierUpdated log: in the change block, or at the block that announced a scheduled change.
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

interface RawLog {
  topics?: string[];
  data?: string;
}

async function uiLogs(logs: Rpc, cfg: EngineConfig, token: Hex, block: bigint): Promise<RawLog[]> {
  const found = await logs.request<unknown>("eth_getLogs", [
    { address: token, fromBlock: toHex(block), toBlock: toHex(block), topics: [cfg.uiMultiplierUpdatedTopic] },
  ]);
  return Array.isArray(found) ? (found as RawLog[]) : [];
}

/** UIMultiplierUpdated data words: (old multiplier, newUIMultiplier, effectiveAt). Null when the data is shorter. */
export function decodeUiLog(data: string | undefined): { newUIMultiplier: bigint; effectiveAt: bigint } | null {
  const hex = (data ?? "").replace(/^0x/, "");
  if (hex.length < 64 * 3) return null;
  return { newUIMultiplier: BigInt(`0x${hex.slice(64, 128)}`), effectiveAt: BigInt(`0x${hex.slice(128, 192)}`) };
}

export interface LogMatch {
  logVerified: boolean;
  announcedBlock: bigint | null;
}

/**
 * Finds the UIMultiplierUpdated log behind a multiplier change at `block`.
 * Immediate change: the log sits in `block` itself. Scheduled change: the contract already held newUIMultiplier = `after`
 * and effectiveAt <= `timestamp` one block earlier, so the announcement block is the first block (within
 * announceLookbackBlocks) holding that schedule, found by bisection over archive reads; its log must carry the same
 * newUIMultiplier and effectiveAt.
 */
export async function matchMultiplierLog(
  readers: ChainReaders,
  cfg: EngineConfig,
  token: Hex,
  change: { block: bigint; timestamp: number; after: bigint },
): Promise<LogMatch> {
  const none: LogMatch = { logVerified: false, announcedBlock: null };
  if ((await uiLogs(readers.logs, cfg, token, change.block)).length > 0) return { logVerified: true, announcedBlock: change.block };
  const prev = change.block - 1n;
  const scheduleAt = async (b: bigint) => ({
    next: await readUint(readers.archive, token, cfg.newUIMultiplierSelector, b),
    at: await readUint(readers.archive, token, cfg.effectiveAtSelector, b),
  });
  const s = await scheduleAt(prev);
  if (s.next !== change.after || s.at === null || s.at === 0n || s.at > BigInt(change.timestamp)) return none;
  const floor = change.block > cfg.announceLookbackBlocks ? change.block - cfg.announceLookbackBlocks : 0n;
  const lo = floor > cfg.historyStartBlock ? floor : cfg.historyStartBlock;
  const announced = await firstTrue(lo, prev, async (b) => {
    const x = await scheduleAt(b);
    return x.next === s.next && x.at === s.at;
  });
  const matched = (await uiLogs(readers.logs, cfg, token, announced)).some((l) => {
    const d = decodeUiLog(l.data);
    return d !== null && d.newUIMultiplier === change.after && d.effectiveAt === s.at;
  });
  return matched ? { logVerified: true, announcedBlock: announced } : none;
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
    const timestamp = await blockTimestamp(readers.archive, p.block);
    out.push({
      token,
      block: p.block,
      timestamp,
      before: p.before,
      after: p.after,
      kind: classifyChange(p.before, p.after, cfg.dividendLikeMaxPct),
      ...(await matchMultiplierLog(readers, cfg, token, { block: p.block, timestamp, after: p.after })),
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
