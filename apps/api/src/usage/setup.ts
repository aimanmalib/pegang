// Wiring for the usage counter: limits.json usage, this project's wallets (config/mainnet.json wallets, plus
// config/sepolia.json projectWallets once that file exists), the "how we count" text from config/i18n/en.json, and host
// addresses kept off the repository (PEGANG_USAGE_EXCLUDE_IPS, comma separated, from deploy/hos.env).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { configDir, loadConfig, loadMessages } from "../config.js";
import type { Db } from "../engine/db.js";
import { usageCounter, type UsageConfig, type UsageCounter } from "./counter.js";

export function projectWallets(dir = configDir()): string[] {
  const mainnet = loadConfig<{ wallets?: Record<string, string> }>("mainnet", dir);
  const out = Object.values(mainnet.wallets ?? {});
  const sepolia = join(dir, "sepolia.json");
  if (existsSync(sepolia)) {
    const s = JSON.parse(readFileSync(sepolia, "utf8")) as { projectWallets?: (string | { address: string })[] };
    for (const w of s.projectWallets ?? []) out.push(typeof w === "string" ? w : w.address);
  }
  return out;
}

export const envExcludeIps = (raw = process.env.PEGANG_USAGE_EXCLUDE_IPS ?? "") =>
  raw.split(",").map((x) => x.trim()).filter(Boolean);

export function usageFromConfig(db: Db, dir = configDir()): UsageCounter {
  const cfg = loadConfig<{ usage: UsageConfig }>("limits", dir).usage;
  const en = loadMessages("en", dir) as { usage: { method: string } };
  return usageCounter(db, cfg, { projectWallets: projectWallets(dir), excludeIps: [...cfg.excludeIps, ...envExcludeIps()], method: en.usage.method });
}
