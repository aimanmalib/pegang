# 0056 Price age on every page and in /v1; weekly report built from the readings it has

Date: 2026-12-09

## Context
ADR 0055 made the engine refresh every pooled token about every 15 minutes, but the pages and the API still marked a
pool price stale only when the last price cycle had failed, and showed its time only inside the source note. A reader
could not tell a price read five minutes ago from one read nine days ago.

The weekly report for Monday 7 Dec 2026 was never built: `/weekly/2026-12-07.json` answered 404 because no token had
readings for the whole weekend (10 tokens had readings, all with holes over 1 h), and the agent stored nothing in that
case. `/api/weekly/<date>` then answered 404 too, so the page said "There is no report for this date" with no reason.

## Decision
- `limits.json engine.price_stale_after_s` (3600). `priceView(db, token, nowS)` marks `pool.stale` when the tick is
  older than that; `pool.asOf` is the tick time (ISO). Age alone decides: since ADR 0055 a refused GeckoTerminal call
  pauses the host but the largest pools are still read on chain, so "the last cycle failed" no longer means "old"
  (measured after this deploy: every price tagged stale, the newest read 3 minutes earlier). Callers that serve pages
  or the API pass the clock; engine-only callers do not, and keep the failed-cycle meaning.
- `/v1/tokens`, `/v1/token/<id>` and `/api/tokens` carry `priceAsOf`, `priceStale` and `priceSource` (`gecko` or
  `onchain`, from ADR 0055), all null with no pool price; `content/api/openapi.json` documents them. `/v1/wallet` and
  the MCP `wallet_units` tool get the same age check through `prices` and each position's `price.stale`.
- `/api/stats.prices` = monitored tokens with a pool price, how many are no older than the limit, the newest tick time
  and the limit. The home page shows it as one more mainnet figure; `/t/<symbol>` and `/w/<address>` show "as of
  <time>" under each price and a stale tag past the limit (`components/AsOf.tsx`, i18n `price.*`).
- Weekly report version 2: every token with a pool or reference reading in the weekend is either covered (as before)
  or listed in `notCovered` with `reason` (`gap`, `no_reference`, `no_pool`), its paired readings and its largest hole;
  the report states `coverage.maxGapS`. The agent stores the report whenever any token has readings, so weeks with
  holes still get a dated, hashed document. A kind 6 notice is recorded only when at least one token covered the
  weekend: a report with no gap figures is not news for the chain. A weekend with no readings at all stores nothing.
- `/api/weekly/<date>` for a past or current Monday with no report answers 200 `{ date, report: null, reason }`
  (`pending` before that Monday's run hour, else `no_readings`); other dates stay 404. `/weekly/<date>.json` (the
  hashed document) stays 404 when there is no document.
- Version 1 reports already stored (2026-11-30) are not rewritten: their bytes are hashed. The page shows their
  symbol-only list as before.

## Undo
Set `price_stale_after_s` very high to return to failure-only staleness. Revert `schedule.ts` to build only when a token
is covered; version 2 reports already stored stay readable by the page.
