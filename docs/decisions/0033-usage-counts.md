# 0033: Honest usage counts on /stats and /v1/stats

Status: accepted (2026-12-07, JR3)

## Context
Judges asked for traction that a reader can trust. Chain counts (passes, agent notices) say nothing about how often people and
programs use the site, the API or the agent documents. The counts must not keep anything that identifies a person, and must not
include our own traffic.

## Decision
- One table, `usage_daily(day, metric, n)`, in its own SQLite file (`usage.db` in the data directory), written by `pegang-api`.
  The engine database stays read-only for the API. No address, IP or user agent is written anywhere.
- Metrics (`apps/api/src/usage/counter.ts`), counted on answered requests (status below 400):
  - `wallet_lookups`: distinct wallets looked up per UTC day (`/api/w/<a>` and `/v1/wallet/<a>`). Duplicates are found with an
    HMAC-SHA256 of the lower-case address under a random 32-byte salt held in memory only and replaced when the UTC day changes.
    At most `usage.seen_max` wallets are remembered per day; past it new wallets are not counted (an undercount, never a double
    count). A restart drops the salt, so a wallet looked up before and after a restart on the same day counts twice; restarts
    are deploys, a few a day at most.
  - `v1_calls_program`: `/v1/*` calls without `x-pegang-client: web`, the header every fetch from the site's own pages sends.
  - `skill_fetches`: GET of `limits.json usage.skillPaths` (`/skill.md`, `/openapi.json`, `/bankr/SKILL.md`).
  - `mcp_calls`: added by the MCP route (JR5) through `counter.add`.
- Left out of every count: requests carrying `x-pegang-measure`; client IPs in `limits.json usage.excludeIps` (loopback and
  private ranges: this host, its containers, the proxy) plus the host's public addresses from `PEGANG_USAGE_EXCLUDE_IPS`
  (`deploy/hos.env`, not tracked, so the origin address is not published); lookups of project wallets (`config/mainnet.json
  wallets`, and `config/sepolia.json projectWallets` once that file exists). The client IP is the one `web/client.ts`
  resolves (Cloudflare headers trusted only from Cloudflare).
- `/api/stats` and `/v1/stats` carry `usage` {today, last7d, days, windowDays, since, method}; `method` is
  `config/i18n/en.json usage.method`. The `/stats` page shows today and the window with the same text from the language files.
  Usage is never added to chain counts or to `distinctUsers`.

## Consequences
- `apps/api/test/usage/counter.test.ts` and the usage block in `apps/api/test/v1/api.test.ts` lock: one wallet twice a day = 1, a
  new day = a new salt, measuring and excluded IPs and project wallets never counted, the site's own calls not in
  `v1_calls_program`, and `usage_daily` columns are exactly day, metric, n.
- Back out: drop the `usage` wiring in `bin/api.ts`; `/stats` hides the section when `usage` is null. Deleting `usage.db` resets the
  counts.
