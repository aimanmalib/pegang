# 0066. Per wallet notice feeds computed on each request

Status: accepted (J2l, 10 Dec 2026).

## Context

The public feeds (`/feed.json`, `/feed.xml`) list every notice. A holder wants only the notices for the tokens their wallet holds
or follows, in a feed reader, without an account, a bot or a stored subscription.

## Decision

- `GET /w/<address>/feed.json` (JSON Feed 1.1) and `GET /w/<address>/feed.xml` (RSS 2.0), in `apps/api/src/web/wallet-feed.ts`.
- Tokens = the wallet's Base position (the same lookup as `/api/w/<address>`, with its per IP limit, cache and stale rules) plus
  the tokens it follows on Base Sepolia now (latest `Followed`/`Unfollowed` event per token in the existing index).
- Notice kinds, item count and `Cache-Control` max-age come from `limits.json web.wallet_feed`; titles from `config/i18n`
  (`notices.walletFeedTitle`, `notices.walletFeedDescription`). Kinds 2 to 5 by default (multiplier scheduled, changed,
  withdrawn, paused features); kind 1 (new token) and 6 (weekly report) are not about a holding.
- Nothing is stored: no subscription table, no address in a database or log. The usage counter's wallet pattern is anchored to
  `/api/w/<address>` and `/v1/wallet/<address>`, so feed fetches are not counted as wallet lookups. Responses carry
  `x-robots-tag: noindex`. Invalid address = 400; limited = 429; chain unreadable = 503, each with `Retry-After`.
- The wallet page links both feeds (`wallet.subscribe*` keys); `skill.md` documents them.

## Consequences

A feed reader polling every few minutes costs one cached position read per wallet per `lookup.cache_s`. Undo: drop the
`walletFeed` dependency in `apps/api/src/bin/api.ts` (routes are not registered) and the `Subscribe` block in `Wallet.tsx`.
