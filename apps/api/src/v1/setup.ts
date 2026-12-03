// Wiring for the public read API: limits from limits.json, the public URL, contract addresses and builder code from config,
// the fixed disclaimer from config/i18n/en.json. The documents are built once at start.
import { loadConfig, loadMessages } from "../config.js";
import { builderSuffix } from "../pass/view.js";
import { openApi, skillMd } from "./docs.js";
import type { ApiLimits, V1Deps } from "./routes.js";

interface Mainnet {
  chainId: number;
  builderCode: { code: string };
  pegang: { agent: string | null; pass: string | null };
}

/** `contracts` overrides the mainnet addresses (local anvil preview). */
export function v1Deps(contracts?: { agent: string; pass: string }): Pick<V1Deps, "limits" | "openapi" | "skill" | "bankrSkill"> {
  const limits = loadConfig<{ api: ApiLimits; web: { public_url: string } }>("limits");
  const mainnet = loadConfig<Mainnet>("mainnet");
  const en = loadMessages("en") as { disclaimer: { full: string }; apiDocs: { notDeployed: string } };
  const doc = openApi(limits.web.public_url, limits.api.per_ip_per_minute);
  const values = {
    publicUrl: limits.web.public_url,
    chainId: mainnet.chainId,
    perMinute: limits.api.per_ip_per_minute,
    pass: contracts?.pass ?? mainnet.pegang.pass,
    agent: contracts?.agent ?? mainnet.pegang.agent,
    builderCode: mainnet.builderCode.code,
    builderSuffix: builderSuffix(mainnet.builderCode.code),
    disclaimer: en.disclaimer.full,
    notDeployed: en.apiDocs.notDeployed,
  };
  const skill = skillMd(values);
  const bankr = skillMd(values, undefined, "bankr");
  return { limits: limits.api, openapi: () => doc, skill: () => skill, bankrSkill: () => bankr };
}
