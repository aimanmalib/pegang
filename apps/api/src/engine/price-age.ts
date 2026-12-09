// How old a pool price may be before pages and the API label it stale (limits.json engine.price_stale_after_s).
// Read once per process; tests pass the value to priceView directly.
import { loadConfig } from "../config.js";

let cached: number | undefined;

export function priceStaleAfterS(): number {
  cached ??= loadConfig<{ engine: { price_stale_after_s: number } }>("limits").engine.price_stale_after_s;
  return cached;
}

/** ISO time of a unix-seconds tick. */
export const isoOf = (ts: number): string => new Date(ts * 1000).toISOString();
