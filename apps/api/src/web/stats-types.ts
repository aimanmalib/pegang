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
  /** Off chain usage counts (usage/counter.ts, KP28); null when the counter is not wired. Never added to chain counts. */
  usage: UsageSummary | null;
}

export interface UsageMetrics {
  wallet_lookups: number;
  v1_calls_program: number;
  skill_fetches: number;
  mcp_calls: number;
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
