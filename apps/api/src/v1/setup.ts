// Wiring for the public read API: limits from limits.json, the public URL, contract addresses and builder code from config,
// the fixed disclaimer from config/i18n/en.json. The documents are built once at start.
import { loadConfig, loadMessages } from "../config.js";
import { builderSuffix } from "../pass/view.js";
import { fillX402, x402Config, x402Texts } from "../x402/config.js";
import { openApi, skillMd, type SkillValues, type X402Doc } from "./docs.js";
import type { ApiLimits, V1Deps } from "./routes.js";

interface Mainnet {
  chainId: number;
  builderCode: { code: string };
  pegang: { agent: string | null; pass: string | null };
}

/** True while flags.x402 is on (ADR 0064). */
export const x402On = (): boolean => loadConfig<{ x402?: boolean }>("flags").x402 === true;

/** The x402 terms the documents describe, or null while flags.x402 is off. */
export function x402Doc(on = x402On()): X402Doc | null {
  if (!on) return null;
  const c = x402Config();
  const perMinute = loadConfig<{ api: ApiLimits }>("limits").api.per_ip_per_minute;
  const description = fillX402(x402Texts().unpaid, { free: perMinute, usd: c.priceUsd, network: c.networkName });
  return { network: c.network, networkName: c.networkName, testnet: c.testnet, asset: c.asset, priceUsd: c.priceUsd, description };
}

/** Values the agent documents are filled with. `contracts` overrides the mainnet addresses (local anvil preview). */
export function skillValues(contracts?: { agent: string; pass: string }, x402 = x402On()): SkillValues {
  const limits = loadConfig<{ api: ApiLimits; web: { public_url: string } }>("limits");
  const texts = x402Texts();
  const c = x402 ? x402Config() : null;
  const overLimit = c ? fillX402(texts.skillOn, { free: limits.api.per_ip_per_minute, usd: c.priceUsd, network: c.networkName }) : texts.skillOff;
  const mainnet = loadConfig<Mainnet>("mainnet");
  const en = loadMessages("en") as { disclaimer: { full: string }; apiDocs: { notDeployed: string } };
  return {
    publicUrl: limits.web.public_url,
    chainId: mainnet.chainId,
    perMinute: limits.api.per_ip_per_minute,
    pass: contracts?.pass ?? mainnet.pegang.pass,
    agent: contracts?.agent ?? mainnet.pegang.agent,
    builderCode: mainnet.builderCode.code,
    builderSuffix: builderSuffix(mainnet.builderCode.code),
    disclaimer: en.disclaimer.full,
    notDeployed: en.apiDocs.notDeployed,
    overLimit,
  };
}

export function v1Deps(contracts?: { agent: string; pass: string }, x402 = x402On()): Pick<V1Deps, "limits" | "openapi" | "skill" | "bankrSkill"> {
  const limits = loadConfig<{ api: ApiLimits; web: { public_url: string } }>("limits");
  const doc = openApi(limits.web.public_url, limits.api.per_ip_per_minute, undefined, x402Doc(x402));
  const values = skillValues(contracts, x402);
  const skill = skillMd(values);
  const bankr = skillMd(values, undefined, "bankr");
  return { limits: limits.api, openapi: () => doc, skill: () => skill, bankrSkill: () => bankr };
}
