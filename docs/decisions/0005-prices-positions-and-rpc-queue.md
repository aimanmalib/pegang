# 0005: Prices, wallet positions and the shared RPC queue

Status: accepted (P1b, 2026-11-15)

## Context

PRD 4.4.4 to 4.4.6 fix the formulas, the price sources and the limits. Several details are left open.

## Decisions

1. **Exact integers for units.** Units are carried as `raw x multiplier` (scale 1e26) and shown with 8 decimals, rounded
   down. USD values use floating point only at the last step. This reproduces the chain's own `balanceOfUI`
   (`floor(raw x uiMultiplier / 1e18)`) exactly on every recorded holder.
2. **Accuracy ground truth is the chain.** `scripts/spike/record-positions.mjs` records, for each vector change block
   `b`, holders whose raw balance is equal at `b - 1` and `b`, with `balanceOfUI` at both blocks. The engine dividend
   must equal `balanceOfUI(b) - balanceOfUI(b - 1)` within one base unit (1e-8 share). PMc's change is +55.9%, a
   ratio change: its test checks that no dividend is counted while units still match the chain.
3. **Holders come from pool contracts.** Both public log hosts refused Transfer range queries on 15 Nov 2026
   (publicnode HTTP 403, mainnet.base.org HTTP 429); per house rule D11 the recorder stopped using them. Pool
   addresses listed by the GeckoTerminal public pools API are public holders and serve the same check.
4. **Dividends for tokens held now.** A position lists tokens with a non-zero balance at the head block; archive reads
   at `block_i - 1` are made only for those tokens and cached (in memory only since ADR 0019). Past holdings of tokens
   sold to zero are out of scope for the position view.
5. **One unavailable archive read does not fail the lookup.** The token is returned with `dividendUnits: null` and
   `historyUnavailable: true`; the UI shows `position.historyUnavailable`.
6. **Queue semantics.** One limiter (`limits.json rpc.concurrency`) is shared by head and archive readers. Transient
   errors retry with exponential back-off (`backoff_base_ms`, capped at `backoff_max_ms`) up to `rpc.retries`
   attempts. Head reads then try each `rpc.headFallbacks` host; archive reads raise `HistoryUnavailableError`. A
   revert is an answer and is never retried; a 403/429 is never retried on that host.
7. **Price refusals.** A 403/429 from GeckoTerminal keeps the last ticks, marks them stale and pauses calls for
   `engine.price_stop_after_refusal_s`. A token with a Coinbase reference price is valued at that price (with its
   timestamp); otherwise at the pool price. The source is always labelled.
8. **Lookup limits.** Every lookup counts toward `lookup.per_ip_per_minute` (fixed one-minute windows), including cache
   hits. One computation per wallet per `lookup.cache_s`; concurrent lookups share it; a failed computation is not
   cached. Client IP selection (Cloudflare header trust) belongs to the HTTP layer.

## Rollback

All of this is engine code behind no route yet. Reverting the P1b commits removes it; the new SQLite tables
(`pool_ticks`, `price_status`, `balance_archive`) are additive and can be dropped.
