// Frozen fixture tokens for the notice agent tests (shapes only; no live data).
import { openDb, saveBootstrap, saveReading, upsertTokens, type Db, type TokenRow } from "../../src/engine/db.js";
import type { Hex, MultiplierChange } from "../../src/engine/types.js";
import { openNoticeTables } from "../../src/agent/store.js";

export const WAD = 10n ** 18n;
export const A: Hex = "0x00000000000000000000000000000000000000a1";
export const B: Hex = "0x00000000000000000000000000000000000000b2";

export function row(address: Hex, symbol: string, paused: string | null = null): TokenRow {
  return { address, symbol, name: symbol, decimals: 8, first_mint_date: "2026-01-01", api_multiplier: "1", nav_price: null, nav_price_updated_at: null, paused_features: paused, monitored: 1 };
}

export function change(token: Hex, block: bigint, before: bigint, after: bigint): MultiplierChange {
  return { token, block, timestamp: 1_700_000_000 + Number(block), before, after, kind: "distribution", logVerified: true };
}

export function freshDb(): Db {
  const db = openDb(":memory:");
  openNoticeTables(db);
  return db;
}

/** Token with history and one reading at `block`. */
export function readToken(db: Db, address: Hex, symbol: string, block: bigint, multiplier: bigint, pending: { m: bigint; at: bigint } | null = null, changes: MultiplierChange[] = [], at = "2026-11-16T00:00:00Z"): void {
  upsertTokens(db, [row(address, symbol)], at);
  saveBootstrap(db, address, 10n, block, changes);
  saveReading(db, { token: address, block, multiplier, newUIMultiplier: pending ? pending.m : multiplier, effectiveAt: pending ? pending.at : 0n }, [], at);
}
