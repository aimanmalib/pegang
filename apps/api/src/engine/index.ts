// Engine wiring: config values in, three non-overlapping timers out (token sync, multiplier poll, pool prices).
import { loadConfig } from "../config.js";
import type { FetchJson } from "./coinbase.js";
import { pollMultipliers, syncTokens, type PollResult } from "./cycle.js";
import { monitoredTokens, type Db } from "./db.js";
import { pollPrices, type HttpGet, type PriceCycle, type PriceLimits } from "./prices.js";
import type { OnchainPriceConfig, PoolKind } from "./prices-onchain.js";
import type { ChainReaders } from "./history.js";
import type { EngineConfig, Hex } from "./types.js";

export interface MainnetConfig {
  history_start_block: number;
  multicall3: Hex;
  coinbaseApi: string;
  rpc: { primary: string; fallbacks: string[]; archive: string[]; logs: string };
  selectors: Record<"multiplier" | "newUIMultiplier" | "effectiveAt" | "balanceOf" | "slot0" | "getReserves", Hex>;
  geckoTerminalApi: string;
  pricePools: { kinds: Record<string, PoolKind>; quotes: Record<string, { symbol: string; decimals: number }> };
  topics: Record<"UIMultiplierUpdated", Hex>;
}

export interface EngineLimits {
  dividend_like_max_pct: number;
  token_sync_interval_s: number;
  multiplier_poll_interval_s: number;
  coinbase_max_pages: number;
  aggregate3_max_calls: number;
  bootstrap_tokens_per_cycle: number;
  price_poll_interval_s: number;
  price_max_addresses_per_call: number;
  price_rotate_per_cycle: number;
  price_stop_after_refusal_s: number;
  price_onchain_top_n: number;
  price_discovery_interval_s: number;
  announce_lookback_blocks: number;
  log_recheck_per_cycle: number;
}

export function engineConfig(mainnet: MainnetConfig, limits: EngineLimits): EngineConfig {
  return {
    historyStartBlock: BigInt(mainnet.history_start_block),
    multiplierSelector: mainnet.selectors.multiplier,
    newUIMultiplierSelector: mainnet.selectors.newUIMultiplier,
    effectiveAtSelector: mainnet.selectors.effectiveAt,
    balanceOfSelector: mainnet.selectors.balanceOf,
    multicall3: mainnet.multicall3,
    uiMultiplierUpdatedTopic: mainnet.topics.UIMultiplierUpdated,
    dividendLikeMaxPct: limits.dividend_like_max_pct,
    aggregate3MaxCalls: limits.aggregate3_max_calls,
    announceLookbackBlocks: BigInt(limits.announce_lookback_blocks),
  };
}

export function priceLimits(limits: EngineLimits): PriceLimits {
  return {
    maxPerCall: limits.price_max_addresses_per_call,
    maxCalls: limits.price_rotate_per_cycle,
    stopAfterRefusalS: limits.price_stop_after_refusal_s,
    onchainTopN: limits.price_onchain_top_n,
    discoveryIntervalS: limits.price_discovery_interval_s,
  };
}

/** On-chain pool reads for the price fallback: archive readers, Multicall3 and config/mainnet.json pricePools. */
export function onchainPrices(mainnet: MainnetConfig, readers: ChainReaders): OnchainPriceConfig {
  return {
    rpc: readers.archive,
    multicall3: mainnet.multicall3,
    kinds: mainnet.pricePools.kinds,
    quotes: mainnet.pricePools.quotes,
    selectors: { slot0: mainnet.selectors.slot0, getReserves: mainnet.selectors.getReserves },
  };
}

export function loadEngineSettings(): { mainnet: MainnetConfig; limits: EngineLimits; cfg: EngineConfig } {
  const mainnet = loadConfig<MainnetConfig>("mainnet");
  const limits = loadConfig<{ engine: EngineLimits }>("limits").engine;
  return { mainnet, limits, cfg: engineConfig(mainnet, limits) };
}

type Task = "tokens" | "multipliers" | "prices";

export interface EngineDeps {
  db: Db;
  readers: ChainReaders;
  fetchJson: FetchJson;
  httpGet: HttpGet;
  mainnet: MainnetConfig;
  limits: EngineLimits;
  onPoll?: (r: PollResult) => void;
  onPrices?: (r: PriceCycle) => void;
  onError?: (task: Task, e: unknown) => void;
}

/** Runs every cycle once immediately, then on their intervals. A cycle never overlaps itself. Returns stop(). */
export function startEngine(d: EngineDeps): () => void {
  const cfg = engineConfig(d.mainnet, d.limits);
  const guard = (task: Task, fn: () => Promise<void>) => {
    let busy = false;
    return async () => {
      if (busy) return;
      busy = true;
      try {
        await fn();
      } catch (e) {
        d.onError?.(task, e);
      } finally {
        busy = false;
      }
    };
  };
  const tokens = guard("tokens", async () => {
    await syncTokens(d.db, d.fetchJson, d.mainnet.coinbaseApi, d.limits.coinbase_max_pages, new Date());
  });
  const multipliers = guard("multipliers", async () => {
    const r = await pollMultipliers(d.db, d.readers, cfg, d.limits.bootstrap_tokens_per_cycle, new Date(), d.limits.log_recheck_per_cycle);
    d.onPoll?.(r);
  });
  const prices = guard("prices", async () => {
    const now = Math.floor(Date.now() / 1000);
    const r = await pollPrices(d.db, d.httpGet, d.mainnet.geckoTerminalApi, monitoredTokens(d.db), priceLimits(d.limits), now, onchainPrices(d.mainnet, d.readers));
    d.onPrices?.(r);
  });
  void tokens().then(() => Promise.all([multipliers(), prices()]));
  const timers = [
    setInterval(prices, d.limits.price_poll_interval_s * 1000),
    setInterval(tokens, d.limits.token_sync_interval_s * 1000),
    setInterval(multipliers, d.limits.multiplier_poll_interval_s * 1000),
  ];
  return () => timers.forEach(clearInterval);
}
