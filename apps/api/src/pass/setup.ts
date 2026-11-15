// Builds the pass route dependencies from config (mainnet.json pegang + internalWallets, limits.json pass + web, i18n card
// text). A chain override (local anvil for browser tests) replaces the mainnet contract addresses and RPC.
import { loadConfig, loadMessages } from "../config.js";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import { symbolMap } from "../web/read.js";
import { passReader, type PassContracts } from "./chain.js";
import type { CardText } from "./card.js";
import type { PassDeps, PassLimits } from "./routes.js";
import type { Candidate } from "./view.js";

interface MainnetPass {
  chainId: number;
  rpc: { primary: string };
  wallets: Record<string, Hex>;
  internalWallets: string[];
  builderCode: { code: string };
  pegang: { agent: Hex | null; pass: Hex | null };
}

export function cardText(lang: "en" | "ms"): CardText & { dateLocale: string } {
  const m = loadMessages(lang) as { card: CardText & { dateLocale: string } };
  return m.card;
}

export function passDeps(
  db: Db,
  mintAllowed: PassDeps["mintAllowed"],
  override?: { contracts: PassContracts; candidates: Candidate[] } | undefined,
): PassDeps {
  const mainnet = loadConfig<MainnetPass>("mainnet");
  const limits = loadConfig<{ pass: PassLimits; web: { public_url: string } }>("limits");
  const { agent, pass } = mainnet.pegang;
  const contracts = override?.contracts ?? (agent && pass ? { chainId: mainnet.chainId, agent, pass, rpc: mainnet.rpc.primary } : null);
  const count = db.prepare("SELECT count(*) AS n FROM multiplier_changes WHERE address = ? AND kind = 'distribution' AND timestamp >= ?");
  return {
    reader: contracts ? passReader(contracts, limits.pass.cache_s) : null,
    candidates: () =>
      override?.candidates ?? Object.entries(symbolMap(db)).map(([address, s]) => ({ address: address as Hex, symbol: s.symbol })),
    dividendEvents: (token, sinceS) => (count.get(token.toLowerCase(), sinceS) as { n: number }).n,
    internal: mainnet.internalWallets.map((k) => mainnet.wallets[k]).filter((w): w is Hex => Boolean(w)),
    builderCode: mainnet.builderCode.code,
    limits: limits.pass,
    publicUrl: limits.web.public_url,
    cardText: { en: cardText("en"), ms: cardText("ms") },
    mintAllowed,
  };
}
