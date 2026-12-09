# 0044: Reply selection is code in the repo, the hand lane only reads

Status: accepted (9 Dec 2026)

## Context
TM5 replies to other `#StocksMaxxing` posts from the owner's account. The hand lane reads the x.com search into a candidate file; something
has to pick at most `repliesPerDay` posts and the text for each. The plan names an untracked filter script, but an untracked filter cannot be
reviewed or tested.

## Decision
- The selection rules live in `scripts/bip/distribution.mjs` (`selectReplies`, CLI `select`) with offline tests on made-up posts. The
  untracked hand-lane wrapper only fetches the monitored symbols from the live API (marked as measurement traffic), passes the authors of
  pending reply items, and writes the picked items.
- Rules, all from `config/bip.json distribution`: status URL whose handle matches the author; not an excluded author; no author twice in
  the Quest (`docs/bip/log.json` plus pending items); not older than `maxAgeHours`; no `match.excludePatterns` or incentive pattern; on
  topic by monitored symbol (earliest in the text, so the reply links that exact token page) or by match phrase; newest first; the
  templates rotate, phrase-only posts get the template without a symbol, `needsLive` templates only when the relay flags are on.
- `excludePatterns` and the phrases are rough topic filters for one candidate file. They are not claimed to catch every trading or
  launch post; the daily limit and the one-reply-per-author rule are the real bound.
- `docs/bip/log.json` records what was actually sent (reply URL and author, or the community message id). No reader counts, no addresses.

## Rollback
Delete the `balas-*` items before the hand lane runs them; the selection code can stay unused.
