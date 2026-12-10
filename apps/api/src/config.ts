import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Repository config/ directory. PEGANG_CONFIG_DIR overrides it (container image layout). */
export function configDir(): string {
  const fromEnv = process.env.PEGANG_CONFIG_DIR;
  if (fromEnv) return resolve(fromEnv);
  return resolve(fileURLToPath(new URL("../../../config", import.meta.url)));
}

export type ConfigName = "mainnet" | "limits" | "flags" | "bip" | "sepolia" | "miniapp";

/** Read one config file. Keys starting with "$" are comments and stripped. */
export function loadConfig<T = Record<string, unknown>>(name: ConfigName, dir = configDir()): T {
  const raw = JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8")) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(raw).filter(([k]) => !k.startsWith("$"))) as T;
}

export type Lang = "en" | "ms";

/** Read one language file from config/i18n/. */
export function loadMessages(lang: Lang, dir = configDir()): Record<string, unknown> {
  return JSON.parse(readFileSync(join(dir, "i18n", `${lang}.json`), "utf8")) as Record<string, unknown>;
}
