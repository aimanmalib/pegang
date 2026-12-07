// Wiring for the inbox: limits from limits.json, the sign-in statement from en.json, signature checks through a chain
// client (EOA and smart contract wallets) and briefings from the pass reader plus archive balances.
import { createPublicClient, fallback, http, type PublicClient } from "viem";
import { loadConfig, loadMessages } from "../config.js";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import type { PassReader } from "../pass/chain.js";
import type { BriefingDeps, BriefingLimits } from "./briefing.js";
import type { InboxDeps } from "./routes.js";
import { Sessions, type SessionLimits, type VerifySignature } from "./session.js";

export type InboxLimits = SessionLimits & BriefingLimits;

export const inboxLimits = () => loadConfig<{ inbox: InboxLimits }>("limits").inbox;

export function statement(): string {
  return (loadMessages("en") as { inbox: { statement: string } }).inbox.statement;
}

export function chainVerifier(client: PublicClient): VerifySignature {
  return (address, message, signature) => client.verifyMessage({ address, message, signature });
}

/** viem client over the ordered host list of config/mainnet.json rpc (primary first): a failing host hands over to the next (ADR 0031). */
export const rpcClient = (urls: string[]) =>
  createPublicClient({ transport: fallback(urls.map((u) => http(u, { retryCount: 0, timeout: 15_000 })), { rank: false, retryCount: 1 }) });

/** Pass clubs from the reader (null = no pass, or no contracts yet). */
export function passClubs(reader: PassReader | null): BriefingDeps["clubs"] {
  return async (a: Hex) => {
    if (!reader) return null;
    const h = await reader.holder(a);
    return h.id === 0n ? null : h.clubs;
  };
}

export function inboxDeps(o: {
  db: Db;
  sessionDb: Db;
  origin: string;
  chainId: number;
  verify: VerifySignature;
  briefing: BriefingDeps;
  ip: InboxDeps["ip"];
}): InboxDeps {
  const limits = inboxLimits();
  return {
    db: o.db,
    sessions: new Sessions(o.sessionDb, { origin: o.origin, chainId: o.chainId, statement: statement() }, limits, o.verify),
    briefing: o.briefing,
    limits,
    origin: o.origin,
    ip: o.ip,
  };
}
