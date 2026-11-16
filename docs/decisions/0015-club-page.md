# 0015 Club page: holder count source and recent members window

Status: accepted (P3d2, 2026-11-16)

## Context
PRD 4.8 asks for `/c/<symbol>`: club size from the chain, the share of holders with a pass using a GeckoTerminal holder
count labelled with its time, the token's notices, and the latest members with shortened addresses. It does not say which
GeckoTerminal endpoint gives the count, how often to ask, how far back to look for members, or what to show before the
contracts are deployed.

## Decision
- Holder count: GeckoTerminal public token info, `GET /networks/base/tokens/<address>/info`, field `holders.count` and
  `holders.last_updated`. Fetched by the API on demand, at most once per token per `limits.json club.holders_cache_s`,
  one request in flight per token. HTTP 403/429 pauses that host for `club.holders_stop_after_refusal_s` and keeps the
  last count (house rule D11). The page shows both GeckoTerminal's update time and Pegang's read time.
- Club size: `clubSize(token)` on PegangPass at one block, minus the project's internal wallets that are in the club (same
  rule as `/v1/stats`). Share = size / holder count, only when both exist.
- Latest members: `ClubJoined` logs for the token over the last `club.members_lookback_blocks` (about one day), newest
  chunk of `club.logs_chunk_blocks` first, stopping once enough distinct holders are found; each is kept only if
  `inClub` is still true at the same block; internal wallets are left out; at most `club.members_max`. A refused log
  query gives "could not be read" instead of a partial list. No indexer: a full member history is out of scope (PRD 3.2).
- Before the contracts exist the route answers `live: false` with the token, the holder count and the notices; the page
  shows "not live yet" for chain figures.
- `/api/c/<symbol>` is a page route, not part of the documented `/v1` API.

## Consequences
The API container makes at most one GeckoTerminal request per token per hour for this page. Members older than the
window are not listed; the size figure still counts them. To undo: remove the `club` dependency from `buildServer`.
