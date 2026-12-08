// Notice agent wiring for Base Sepolia (SP4b): the poster exists only when the notices_onchain switch is on, sepolia.json
// has the agent contract, and the key in the container environment is its attester (never logged). Mainnet posting
// waits for the mainnet deploy (P2d).
import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { loadConfig } from "../config.js";
import type { Hex } from "../engine/types.js";
import type { SepoliaConfig } from "../relay/setup.js";
import type { NoticePoster, NoticeSettings } from "./cycle.js";
import { noticePoster } from "./post.js";

export interface AgentLimits {
  notices_per_day: number;
  attester_min_notices: number;
  onchainPerDay: number;
  reconcile_grace_s: number;
  log_page_blocks: number;
  log_margin_blocks: number;
  post_gas: number;
}

type SepoliaNotices = SepoliaConfig & { deployBlock: number | null; noticesOnchainFromId: number | null };

/** Settings for one agent; `onchain` is true only when a poster was built. */
export function noticeSettings(lim: AgentLimits, publicUrl: string, onchain: boolean, fromId: number): NoticeSettings {
  return {
    onchain,
    perDay: Math.min(lim.notices_per_day, lim.onchainPerDay),
    attesterMinNotices: lim.attester_min_notices,
    publicUrl,
    fromId,
    reconcileGraceS: lim.reconcile_grace_s,
  };
}

export function sepoliaPoster(o: { on: boolean; key: string | undefined; limits: AgentLimits }): { poster: NoticePoster; fromId: number } | { off: string } {
  if (!o.on) return { off: "switch_off" };
  const c = loadConfig<SepoliaNotices>("sepolia");
  if (!c.agent || c.deployBlock === null || c.noticesOnchainFromId === null) return { off: "contracts_missing" };
  if (!o.key || !/^0x[0-9a-fA-F]{64}$/.test(o.key)) return { off: "key_missing" };
  const account = privateKeyToAccount(o.key as Hex);
  if (account.address.toLowerCase() !== c.attester.toLowerCase()) return { off: "key_not_attester" };
  const client = createPublicClient({ transport: http(c.rpc, { retryCount: 1, timeout: 15_000 }) });
  const wallet = createWalletClient({ account, transport: http(c.rpc, { retryCount: 0, timeout: 15_000 }) });
  const poster = noticePoster({
    client,
    wallet,
    account,
    chainId: c.chainId,
    agent: c.agent,
    suffix: c.builderSuffix,
    deployBlock: BigInt(c.deployBlock),
    pageBlocks: BigInt(o.limits.log_page_blocks),
    marginBlocks: BigInt(o.limits.log_margin_blocks),
    postGas: BigInt(o.limits.post_gas),
  });
  return { poster, fromId: c.noticesOnchainFromId };
}
