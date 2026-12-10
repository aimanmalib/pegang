// Base Sepolia (testnet) counts for /stats and /v1/stats (SP5, KP19, KP24). A sync step reads the mirror contracts' logs
// from the last scanned block (deployBlock at first) in pages of limits.json agent.log_page_blocks, at most
// sepolia_stats.max_pages_per_sync pages per step, and stores them (index-store.ts). Users are distinct wallets with a
// pass or an active follow, project wallets excluded; agent notices are agent work and never added to users.
import { createPublicClient, http, parseAbi, type PublicClient } from "viem";
import { loadConfig } from "../config.js";
import type { Hex } from "../engine/types.js";
import type { SepoliaStats } from "../web/stats-types.js";
import type { IndexedEvent, SepoliaIndex } from "./index-store.js";

export type { SepoliaStats };

const AGENT_EVENTS = parseAbi(["event Notice(uint256 indexed id, address indexed token, uint8 indexed kind, bytes32 dataHash, string uri)"]);
const PASS_EVENTS = parseAbi([
  "event PassIssued(address indexed holder, uint256 indexed tokenId, uint256 mainnetBlock, bytes32 consentHash)",
  "event Followed(address indexed follower, address indexed token, bytes32 consentHash)",
  "event Unfollowed(address indexed follower, address indexed token)",
]);

export interface SepoliaStatsLimits {
  sync_s: number;
  max_pages_per_sync: number;
  confirm_blocks: number;
}

export interface SepoliaDeployment {
  chainId: number;
  explorer: string;
  explorers: Record<string, string>;
  agent: Hex;
  pass: Hex;
  deployBlock: number;
  projectWallets: { role: string; chainId: number; address: Hex }[];
}

export const sepoliaStatsLimits = () => loadConfig<{ sepolia_stats: SepoliaStatsLimits }>("limits").sepolia_stats;

const addressUrl = (explorer: string, a: string) => `${explorer.replace(/\/$/, "")}/address/${a}`;

/** Read up to `maxPages` pages of logs after the cursor; returns whether the index reached the confirmed head. */
export async function syncIndex(
  client: PublicClient,
  index: SepoliaIndex,
  d: Pick<SepoliaDeployment, "agent" | "pass" | "deployBlock">,
  o: { page: bigint; maxPages: number; confirm: bigint },
): Promise<boolean> {
  const head = (await client.getBlockNumber({ cacheTime: 0 })) - o.confirm;
  let from = (index.lastBlock() ?? BigInt(d.deployBlock) - 1n) + 1n;
  for (let i = 0; i < o.maxPages && from <= head; i++) {
    const to = from + o.page - 1n < head ? from + o.page - 1n : head;
    const [agentLogs, passLogs] = await Promise.all([
      client.getLogs({ address: d.agent, events: AGENT_EVENTS, fromBlock: from, toBlock: to, strict: true }),
      client.getLogs({ address: d.pass, events: PASS_EVENTS, fromBlock: from, toBlock: to, strict: true }),
    ]);
    const events: IndexedEvent[] = [];
    for (const l of agentLogs) {
      events.push({ block: l.blockNumber, logIndex: l.logIndex, kind: "notice", wallet: null, token: null, uri: l.args.uri, hash: l.args.dataHash });
    }
    for (const l of passLogs) {
      const base = { block: l.blockNumber, logIndex: l.logIndex, uri: null, hash: null };
      if (l.eventName === "PassIssued") events.push({ ...base, kind: "pass", wallet: l.args.holder, token: null });
      else events.push({ ...base, kind: l.eventName === "Followed" ? "follow" : "unfollow", wallet: l.args.follower, token: l.args.token });
    }
    index.addPage(events, to);
    from = to + 1n;
  }
  return from > head;
}

export function sepoliaStats(index: SepoliaIndex, d: SepoliaDeployment, caughtUp: boolean): SepoliaStats {
  const { notices, ...counts } = index.counts();
  const last = index.lastBlock();
  return {
    chainId: d.chainId,
    network: "base-sepolia",
    contracts: { agent: { address: d.agent, url: addressUrl(d.explorer, d.agent) }, pass: { address: d.pass, url: addressUrl(d.explorer, d.pass) } },
    agentNotices: notices,
    ...counts,
    projectWalletsExcluded: d.projectWallets.map((w) => ({
      role: w.role,
      chainId: w.chainId,
      address: w.address,
      url: addressUrl(d.explorers[String(w.chainId)] ?? d.explorer, w.address),
    })),
    asOfBlock: last === null ? null : last.toString(),
    catchingUp: !caughtUp,
  };
}

/** Production wiring: null unless config/sepolia.json names both contracts. `sync()` is single-flight and never throws. */
export function sepoliaStatsSource(index: (d: SepoliaDeployment) => SepoliaIndex, client?: PublicClient) {
  const c = loadConfig<SepoliaDeployment & { rpc: string; agent: Hex | null; pass: Hex | null }>("sepolia");
  if (!c.agent || !c.pass) return null;
  const d: SepoliaDeployment = { ...c, agent: c.agent, pass: c.pass, explorers: c.explorers ?? {} };
  const limits = sepoliaStatsLimits();
  const page = BigInt(loadConfig<{ agent: { log_page_blocks: number } }>("limits").agent.log_page_blocks);
  const rpc = client ?? createPublicClient({ transport: http(c.rpc, { retryCount: 1, timeout: 15_000 }) });
  const idx = index(d);
  let caughtUp = false;
  let running: Promise<void> | null = null;
  const sync = () =>
    (running ??= syncIndex(rpc, idx, d, { page, maxPages: limits.max_pages_per_sync, confirm: BigInt(limits.confirm_blocks) })
      .then((done) => void (caughtUp = done))
      .catch(() => void (caughtUp = false))
      .finally(() => void (running = null)));
  return { sync, stats: () => sepoliaStats(idx, d, caughtUp), followed: (wallet: string) => idx.followedTokens(wallet), syncS: limits.sync_s, deployment: d, client: rpc };
}
