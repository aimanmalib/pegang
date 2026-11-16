# 0017 Weekly report: weekend window, reference price per tick, coverage rule and schedule

Status: accepted (P4b, 2026-11-16)

## Context
PRD 4.6.4 asks for a weekly report every Monday 13:00 UTC, starting the first Monday after Pegang's price ticks cover a
full weekend: for each token with a reference price (`nav_price`) the highest and lowest pool gap over the weekend,
liquidity, last week's events and this week's scheduled updates; a page `/weekly/<date>`, a kind 6 notice only when the
contracts are live, and post material. It does not define the weekend, what "cover" means, where past reference prices
come from, or how the job is scheduled.

## Decision
- Reference price per tick: the engine stored only the latest `nav_price`. Each price cycle now also writes `nav_ticks`
  (address, tick time, `nav_price`, `nav_price_updated_at`) for every pool tick of a token that has a reference price.
  A gap is `pool / reference - 1` at the same tick. Ticks recorded before this change have no reference price and are not
  used (no back-filling with today's price).
- Weekend: Friday 21:00 UTC (US close in winter) to Monday 00:00 UTC, as hour offsets from Monday 00:00 UTC in
  `limits.json weekly` (`weekend_from_h`, `weekend_to_h`), so a summer close or a different window is a config change.
- Coverage: a token counts only when its ticks reach both ends of the window and no hole between ticks (or at either edge)
  is wider than `weekly.coverage_max_gap_s` (3600 s, twelve 5-minute cycles). Tokens with a reference price but holes are
  listed as not covered. A report is stored only when at least one token is covered; so the first report is the first
  Monday after a fully covered weekend, and a Monday after an agent outage is skipped rather than published with gaps.
- Last week = the seven days before the report's Monday 00:00 UTC: multiplier changes by block time, notices by record
  time (kind 6 excluded). Scheduled this week = a pending multiplier update whose effective time falls in the report's
  Monday to the next Monday.
- Schedule: inside `pegang-agent` (the only writer of the engine database), a timer every `weekly.check_interval_s` calls
  the weekly cycle; from Monday `weekly.run_hour_utc` it builds that Monday's report once (`weekly_reports`, primary key =
  date). No cron, no sleep, no extra container.
- Document: the report is canonical JSON (same rule as notices); `/weekly/<date>.json` serves those exact bytes and
  `dataHash = keccak256(bytes)`. When notices go on chain, the same transaction that stores the report records a kind 6
  notice (token = zero address, ref = date, after = dataHash), posted by the notice cycle. Until then nothing goes on chain.
- Post material: `GET /api/weekly/<date>` returns EN and BM drafts from `i18n weekly.post` / `postToken` / `postQuiet`
  (token with the widest absolute gap, facts only, "not advice"); a test keeps each draft within 280 characters with the
  real public URL. The owner posts; Pegang never does.
- Tests use the agent's first recorded night (`evidence/fixtures/pool-ticks-2026-11-15.json`, real GeckoTerminal ticks,
  15 Nov 20:50 to 23:58 UTC, with one later reference reading because none was stored then). It does not cover a full
  weekend and has a real 65 minute hole, so the full-weekend case uses a frozen synthetic weekend. The preview server
  seeds one report from the recorded night.

## Consequences
- The first possible report is Monday 23 Nov 2026 if the agent with `nav_ticks` runs through the weekend of 20 to 23 Nov.
- `nav_ticks` grows by one row per token with a reference price per price cycle (about 12 tokens x 288 per day).
- Rollback: remove the weekly timer from `bin/agent.ts`; the tables can stay (nothing else reads them).
