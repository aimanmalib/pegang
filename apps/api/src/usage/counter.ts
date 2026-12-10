// Honest usage counts (KP28, ADR 0033): one table, usage_daily(day, metric, n). No address, IP or user agent is stored anywhere.
// - wallet_lookups: distinct wallets looked up per UTC day. Duplicates are found with an HMAC of the address under a random salt
//   that lives in process memory only and is replaced when the UTC day changes; only the count is written.
// - v1_calls_program: answered /v1/* calls without the header the site's own pages send (x-pegang-client: web) or the MCP
//   route sets on the /v1 request behind a tool call (x-pegang-client: mcp; that call is counted once, as mcp_calls).
// - skill_fetches: answered GET of the agent documents (limits.json usage.skillPaths).
// - mcp_calls: MCP tool calls (counted by the MCP route through `add`).
// - x402_settled: x402 payments settled past the free limit (ADR 0064), counted through `add`; payers in projectWallets are left out.
// Left out of every count: requests with x-pegang-measure, client IPs in limits.json usage.excludeIps (plus the host's own
// address from the environment), and lookups of this project's own wallets.
import { createHmac, randomBytes } from "node:crypto";
import { BlockList, isIP } from "node:net";
import Database from "better-sqlite3";
import type { Db } from "../engine/db.js";
import type { UsageDay, UsageMetrics, UsageSummary } from "../web/stats-types.js";

export const METRICS = ["wallet_lookups", "v1_calls_program", "skill_fetches", "mcp_calls", "x402_settled"] as const;
export type Metric = (typeof METRICS)[number];

export const USAGE_SCHEMA = "CREATE TABLE IF NOT EXISTS usage_daily (day TEXT NOT NULL, metric TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, metric));";

export interface UsageConfig {
  excludeIps: string[];
  skillPaths: string[];
  /** Most distinct wallets remembered per day; past it further new wallets are not counted (an undercount, never a double count). */
  seen_max: number;
  /** Days in the window shown on /stats (today included). */
  days: number;
}

export interface UsageRequest {
  method: string;
  url: string;
  ip: string;
  headers: Record<string, string | string[] | undefined>;
}

export interface UsageCounter {
  /** Called once per answered request (onResponse). */
  record(req: UsageRequest, status: number): void;
  /** Adds one to a metric for a request (MCP tool calls); exclusions still apply. */
  add(metric: Metric, req: Pick<UsageRequest, "ip" | "headers">): void;
  /** True for one of this project's own wallets (never counted). */
  isProjectWallet(address: string): boolean;
  summary(): UsageSummary;
}

export function openUsageDb(path: string): Db {
  const db = new Database(path);
  if (path !== ":memory:") db.pragma("journal_mode = WAL");
  db.exec(USAGE_SCHEMA);
  return db;
}

const WALLET = /^\/(?:api\/w|v1\/wallet)\/(0x[0-9a-fA-F]{40})$/;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const zero = (): UsageMetrics => ({ wallet_lookups: 0, v1_calls_program: 0, skill_fetches: 0, mcp_calls: 0, x402_settled: 0 });
const header = (h: UsageRequest["headers"], k: string) => {
  const v = h[k];
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
};

function blockList(cidrs: string[]): BlockList {
  const list = new BlockList();
  for (const c of cidrs) {
    const [net = "", bits] = c.split("/");
    const type = isIP(net) === 6 ? "ipv6" : "ipv4";
    if (isIP(net) === 0) continue;
    if (bits === undefined) list.addAddress(net, type);
    else list.addSubnet(net, Number(bits), type);
  }
  return list;
}

export interface CounterOptions {
  projectWallets: string[];
  /** limits.json usage.excludeIps plus host addresses from the environment. */
  excludeIps: string[];
  method: string;
  nowMs?: () => number;
  salt?: () => Buffer;
}

export function usageCounter(db: Db, cfg: UsageConfig, o: CounterOptions): UsageCounter {
  db.exec(USAGE_SCHEMA);
  const nowMs = o.nowMs ?? Date.now;
  const newSalt = o.salt ?? (() => randomBytes(32));
  const excluded = blockList(o.excludeIps);
  const project = new Set(o.projectWallets.map((a) => a.toLowerCase()));
  const skills = new Set(cfg.skillPaths);
  const bump = db.prepare("INSERT INTO usage_daily (day, metric, n) VALUES (?, ?, 1) ON CONFLICT (day, metric) DO UPDATE SET n = n + 1");
  let today = "";
  let salt: Buffer = Buffer.alloc(0);
  let seen = new Set<string>();

  const day = () => {
    const d = dayOf(nowMs());
    if (d !== today) {
      today = d;
      salt = newSalt();
      seen = new Set();
    }
    return d;
  };
  const skip = (req: Pick<UsageRequest, "ip" | "headers">) => {
    if (header(req.headers, "x-pegang-measure") !== "") return true;
    const ip = req.ip.startsWith("::ffff:") ? req.ip.slice(7) : req.ip;
    const type = isIP(ip);
    return type !== 0 && excluded.check(ip, type === 6 ? "ipv6" : "ipv4");
  };
  const add = (metric: Metric) => bump.run(day(), metric);

  return {
    record(req, status) {
      if (status >= 400 || skip(req)) return;
      const path = req.url.split("?")[0] ?? "";
      const wallet = WALLET.exec(path)?.[1]?.toLowerCase();
      if (wallet && project.has(wallet)) return;
      if (wallet && req.method === "GET") {
        const d = day();
        const key = createHmac("sha256", salt).update(wallet).digest("hex");
        if (!seen.has(key) && seen.size < cfg.seen_max) {
          seen.add(key);
          bump.run(d, "wallet_lookups");
        }
      }
      const client = header(req.headers, "x-pegang-client");
      if (path.startsWith("/v1/") && client !== "web" && client !== "mcp") add("v1_calls_program");
      if (req.method === "GET" && skills.has(path)) add("skill_fetches");
    },
    add(metric, req) {
      if (!skip(req)) add(metric);
    },
    isProjectWallet: (address) => project.has(address.toLowerCase()),
    summary() {
      const end = day();
      const start = dayOf(Date.parse(`${end}T00:00:00Z`) - (cfg.days - 1) * 86_400_000);
      const rows = db.prepare("SELECT day, metric, n FROM usage_daily WHERE day >= ? AND day <= ? ORDER BY day").all(start, end) as { day: string; metric: string; n: number }[];
      const days: UsageDay[] = [];
      for (let i = 0; i < cfg.days; i += 1) days.push({ day: dayOf(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000), ...zero() });
      const last7d = zero();
      for (const r of rows) {
        if (!(METRICS as readonly string[]).includes(r.metric)) continue;
        const m = r.metric as Metric;
        const d = days.find((x) => x.day === r.day);
        if (d) d[m] = r.n;
        last7d[m] += r.n;
      }
      const first = db.prepare("SELECT min(day) AS d FROM usage_daily").get() as { d: string | null };
      const last = days.at(-1);
      const todayCounts = last ? { wallet_lookups: last.wallet_lookups, v1_calls_program: last.v1_calls_program, skill_fetches: last.skill_fetches, mcp_calls: last.mcp_calls, x402_settled: last.x402_settled } : zero();
      return { today: todayCounts, last7d, days, windowDays: cfg.days, since: first.d, method: o.method };
    },
  };
}
