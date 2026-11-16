# 0019: Balances read for wallet lookups stay in memory only

Status: accepted (2026-11-16, P4d review fix)

## Context

ADR 0005 cached archive balances (`balanceOf` at `block_i - 1`) forever in a SQLite table keyed by wallet, token and
block, and ADR 0007 put that table in the API's own `api.db`. A past balance never changes, so the cache was correct, but
it meant every looked-up wallet that held a token with a distribution stayed on disk for good. That contradicts the
privacy promise in `docs/SECURITY.md` and leaves a record of who was looked up.

## Decision

- Archive balances live in a bounded in-memory map (`apps/api/src/engine/balance-cache.ts`): an entry expires after
  `limits.json lookup.archive_cache_s` seconds and at most `lookup.archive_cache_entries` entries are kept, oldest first.
  A restart clears it.
- No SQLite table holds wallet lookups. The engine database drops the unused `balance_archive` table when the agent opens
  it, and the API deletes the former `api.db` (with its WAL files) at start.
- The SECURITY privacy section states exactly what is held, where and for how long.

## Consequences

A wallet looked up again after the window costs one archive read per distribution again; the cold lookup p95 in
`docs/MEASURED.md` was measured without cache hits, so it is unchanged. Undo: put a persistent store behind the
`BalanceCache` interface, and rewrite the privacy section before doing so.
