// Shared engine types. Multipliers are WAD-scaled (1e18) integers read from the chain, never API floats.

export type Hex = `0x${string}`;

export interface EngineConfig {
  /** Lower bound for the creation-block search (config/mainnet.json history_start_block). */
  historyStartBlock: bigint;
  multiplierSelector: Hex;
  newUIMultiplierSelector: Hex;
  effectiveAtSelector: Hex;
  balanceOfSelector: Hex;
  multicall3: Hex;
  uiMultiplierUpdatedTopic: Hex;
  /** config/limits.json engine.dividend_like_max_pct */
  dividendLikeMaxPct: number;
  /** config/limits.json engine.aggregate3_max_calls */
  aggregate3MaxCalls: number;
  /** config/limits.json engine.announce_lookback_blocks: how far before a scheduled change its announcement is searched. */
  announceLookbackBlocks: bigint;
}

export type ChangeKind = "distribution" | "ratio";

export interface MultiplierChange {
  token: Hex;
  block: bigint;
  /** Unix seconds of `block`. */
  timestamp: number;
  before: bigint;
  after: bigint;
  kind: ChangeKind;
  /**
   * True when a UIMultiplierUpdated log matches this change: one in `block` itself, or (a scheduled change) the log that
   * announced newUIMultiplier = `after` with effectiveAt <= `timestamp`.
   */
  logVerified: boolean;
  /** Block of the matching log (equal to `block` for an immediate change); null when no log matched. */
  announcedBlock?: bigint | null;
}

export interface TokenReading {
  token: Hex;
  block: bigint;
  multiplier: bigint | null;
  newUIMultiplier: bigint | null;
  effectiveAt: bigint | null;
}
