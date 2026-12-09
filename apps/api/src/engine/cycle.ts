// One engine cycle each: token sync (Coinbase API) and multiplier poll (chain). The scheduler in index.ts calls these.
import { fetchAllTokens, toTokenRow, type FetchJson } from "./coinbase.js";
import { changesToRecheck, monitoredTokens, saveBootstrap, saveLogMatch, saveReading, tokenState, upsertTokens, type Db, type TokenRow } from "./db.js";
import { bootstrapHistory, changesBetween, matchMultiplierLog, type ChainReaders } from "./history.js";
import { readTokenStates } from "./multicall.js";
import { headBlock } from "./rpc.js";
import type { EngineConfig, Hex, MultiplierChange } from "./types.js";

export async function syncTokens(db: Db, fetchJson: FetchJson, base: string, maxPages: number, now: Date): Promise<number> {
  const rows = (await fetchAllTokens(fetchJson, base, maxPages)).map(toTokenRow).filter((r): r is TokenRow => r !== null);
  upsertTokens(db, rows, now.toISOString());
  return rows.filter((r) => r.monitored).length;
}

export interface PollResult {
  head: bigint;
  bootstrapped: Hex[];
  newChanges: MultiplierChange[];
  /** Monitored tokens still waiting for their one-time history (bounded per cycle). */
  pendingBootstrap: number;
  /** Stored unverified changes matched again with the scheduled-change search this cycle (ADR 0054). */
  rechecked: number;
  /** Of those, rechecks a host refused or failed; they stay unverified and are not tried again. */
  recheckFailed: number;
}

/**
 * Multiplier poll at the head block: bootstraps up to `bootstrapPerCycle` new tokens, then one aggregate3 read for all
 * bootstrapped tokens. A changed multiplier triggers bisection over (last history block, head] for the exact block.
 */
export async function pollMultipliers(
  db: Db,
  readers: ChainReaders,
  cfg: EngineConfig,
  bootstrapPerCycle: number,
  now: Date,
  recheckPerCycle: number,
): Promise<PollResult> {
  const head = await headBlock(readers.archive);
  const tokens = monitoredTokens(db);
  const fresh = tokens.filter((t) => tokenState(db, t) === null);
  const bootstrapped: Hex[] = [];
  const newChanges: MultiplierChange[] = [];
  for (const token of fresh.slice(0, bootstrapPerCycle)) {
    const b = await bootstrapHistory(readers, cfg, token, head);
    if (!b) continue;
    saveBootstrap(db, token, b.createdBlock, head, b.changes);
    bootstrapped.push(token);
    newChanges.push(...b.changes);
  }
  const live = tokens.filter((t) => tokenState(db, t) !== null);
  for (const reading of await readTokenStates(readers.archive, cfg, live, head)) {
    const state = tokenState(db, reading.token);
    if (!state) continue;
    let changes: MultiplierChange[] = [];
    const moved = state.multiplier !== null && reading.multiplier !== null && reading.multiplier !== state.multiplier;
    if (moved && head > state.historyBlock) changes = await changesBetween(readers, cfg, reading.token, state.historyBlock, head);
    saveReading(db, reading, changes, now.toISOString());
    newChanges.push(...changes);
  }
  const r = await recheckLogs(db, readers, cfg, recheckPerCycle);
  return { head, bootstrapped, newChanges, pendingBootstrap: Math.max(0, fresh.length - bootstrapped.length), rechecked: r.rechecked, recheckFailed: r.failed };
}

/**
 * Changes stored before the scheduled-change search (ADR 0054) get that search once; at most `limit` per cycle.
 * A refused or failed read (the logs host answers 403 for old blocks) leaves that change unverified and marks it searched,
 * so the host is not asked again and the multiplier poll still completes.
 */
export async function recheckLogs(db: Db, readers: ChainReaders, cfg: EngineConfig, limit: number): Promise<{ rechecked: number; failed: number }> {
  const rows = limit > 0 ? changesToRecheck(db, limit) : [];
  let failed = 0;
  for (const c of rows) {
    const m = await matchMultiplierLog(readers, cfg, c.token, c).catch(() => {
      failed += 1;
      return { logVerified: false, announcedBlock: null };
    });
    saveLogMatch(db, c.token, c.block, m.logVerified, m.announcedBlock);
  }
  return { rechecked: rows.length, failed };
}
