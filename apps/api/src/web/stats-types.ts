// Response shapes of /api/stats and /v1/stats (web/record.ts, web/read.ts). No imports, so the web app imports these
// types directly instead of keeping a copy (apps/web/src/api.ts).

export interface RecordedCounts {
  /** Every notice the agent recorded (off chain until the notice contract is live, then posted). */
  notices: number;
  /** Of those, how many are posted on chain. */
  noticesOnchain: number;
  /** created_at of the oldest notice (ISO), null with no notices. */
  noticesSince: string | null;
  /** Multiplier changes recorded as distributions. */
  distributions: number;
}

export interface ProofNotice {
  id: number;
  symbol: string;
  kind: number;
  block: string;
  /** Multiplier before and after (1e18 scale, decimal text). */
  before: string;
  after: string;
  /** When the agent recorded the notice (ISO). */
  recordedAt: string;
  /** When the scheduled change took effect (unix seconds). */
  effectiveAt: number;
  /** effectiveAt minus the recording time, whole seconds; positive means recorded ahead of the change. */
  leadS: number;
}

export interface Stats {
  tokensMonitored: number;
  tokensWithHistory: number;
  distributions: number;
  ratioChanges: number;
  latestBlock: string | null;
  /** Holder Passes come from the contract; null until it is live (and hidden while mint_ui is off). */
  passHolders: number | null;
  /** Notices the agent recorded (web/record.ts): all of them, the onchain share and the oldest recording time. */
  notices: number;
  noticesOnchain: number;
  noticesSince: string | null;
  /** The notice the home page shows as agent proof (limits.json web.proof_notice_id). */
  proof: ProofNotice | null;
  /** Pool price freshness over monitored tokens (P16b): with a pool price, no older than staleAfterS, newest tick time. */
  prices: { total: number; fresh: number; newestAsOf: string | null; staleAfterS: number };
  /** Off chain usage counts (usage/counter.ts, KP28); null when the counter is not wired. Never added to chain counts. */
  usage: UsageSummary | null;
  /** Base Sepolia (testnet) counts from the mirror contracts' logs (sepolia/stats.ts); null when not configured. */
  sepolia: SepoliaStats | null;
}

export interface LinkedAddress {
  address: string;
  /** Block explorer page of the address. */
  url: string;
}

/** The `sepolia` object of /api/stats and /v1/stats (SP5, KP24). Users and agent notices are never added together. */
export interface SepoliaStats {
  chainId: number;
  network: "base-sepolia";
  contracts: { agent: LinkedAddress; pass: LinkedAddress };
  /** Distinct wallets with a Holder Pass or an active follow, project wallets excluded. */
  distinctUsers: number;
  passes: number;
  holders: number;
  followers: number;
  /** Notices the agent posted on chain: agent work, not users. */
  agentNotices: number;
  uniqueUri: number;
  uniqueHash: number;
  /** Pass and follow events caused by project wallets (left out of every count above). */
  projectHits: number;
  projectWalletsExcluded: (LinkedAddress & { role: string; chainId: number })[];
  /** Last block counted, null before the first page is read. */
  asOfBlock: string | null;
  /** True while the index is still behind the chain head. */
  catchingUp: boolean;
}

export interface UsageMetrics {
  wallet_lookups: number;
  v1_calls_program: number;
  skill_fetches: number;
  mcp_calls: number;
  /** x402 payments settled past the free limit (Base Sepolia testnet; project wallets left out). */
  x402_settled: number;
}

export interface UsageDay extends UsageMetrics {
  /** UTC day, YYYY-MM-DD. */
  day: string;
}

export interface UsageSummary {
  /** The current UTC day so far. */
  today: UsageMetrics;
  /** Sums over the window (windowDays days, today included). */
  last7d: UsageMetrics;
  /** One entry per day of the window, oldest first. */
  days: UsageDay[];
  windowDays: number;
  /** First day with any count, null before the first. */
  since: string | null;
  /** How the counts are made (config/i18n/en.json usage.method). */
  method: string;
}

/** Pool price time (ISO), whether it is older than limits.json engine.price_stale_after_s, and where it came from (P16b). */
export interface PriceFields {
  priceAsOf: string | null;
  priceStale: boolean | null;
  priceSource: "gecko" | "onchain" | null;
}
