# 0004: Engine token sync and multiplier history

Date: 2026-11-15. Status: accepted.

## Context

PRD 4.4 (items 1 to 3) and K6 fix the method: Coinbase API token list every 10 minutes, a one-time archive bisection per
token for its creation block and every `multiplier()` change, then a 5-minute `aggregate3` poll with bisection over the
range since the last reading and an `eth_getLogs` check. It leaves storage shape, batching, test doubles and a few edge
cases open.

## Decision

- Code lives in `apps/api/src/engine/` as small modules: `rpc` (JSON-RPC client, D11 stop on HTTP 403/429), `bisect`,
  `history`, `multicall`, `classify`, `coinbase`, `db`, `cycle` (one sync and one poll), `index` (config wiring and two
  non-overlapping timers).
- Multipliers, blocks and balances are stored as decimal text (no float, no 53-bit limit). The API `multiplier` float is
  kept as `api_multiplier` for reference only; every calculation uses the chain WAD value.
- A zero `multiplier()` answer, an empty answer and a revert all mean "token not created yet" (the recorded spike shows
  both an empty answer and a revert below the creation block).
- New values in config: `mainnet.json` `history_start_block` (PRD name and default 48,000,000); `limits.json` `engine`
  intervals (600 s, 300 s), `coinbase_max_pages`, `aggregate3_max_calls` (calls per Multicall3 batch) and
  `bootstrap_tokens_per_cycle` (one-time histories per poll, so a cold start does not send thousands of archive reads to
  the public RPC in one burst).
- Each change records whether `UIMultiplierUpdated` was found in its block (`log_verified`). A missing log does not drop
  the change; the bisection result is the source of truth and the flag is shown for audit.
- Company logos from the API are not stored (PRD 0.8: no company logos).
- The shared RPC queue (concurrency 4, back-off, head fallbacks) is part of the next slice (PRD 4.4.6); this slice uses
  the plain client.
- Offline tests replay `evidence/fixtures/rpc-spike.json`: an unrecorded block is answered only when the recorded probes on
  both sides agree, otherwise the fake throws. The engine probes different blocks than the spike (it starts at
  `history_start_block`), yet all three vectors come out exact. Changing one recorded value turns the test red.

## Rollback

The engine is not started by any process yet. Reverting the slice commits removes it without data migration.
