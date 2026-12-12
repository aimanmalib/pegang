# 0075 Showcase roundup reply kept apart from the Showcase message

Date: 2026-12-12. Status: accepted.

## Context
ADR 0048 allows one `showcase` entry: a reply under our own submission post. Round 5 of the review (J5b) added a second, different
reply: one message naming all three entries (Pegang, Sharefeed, Sampul) under the most recent post written by @buildonbase about the
Quest. Logging it as `showcase` would break the one-per-Quest rule and the "under our submission post" check, both of which still hold.

## Decision
- New log kind `showcase-roundup` in `docs/bip/log.json`: `target` is a status on @buildonbase, `url` is on the project account,
  `sentAt` is the hand-lane completion time, `projects` lists the entries named.
- `distribution.test.mjs` accepts at most one such entry. It is not a TM5 reply: it does not count toward `repliesPerDay` and its
  target author is not added to the reply author list.

## Consequences
Rollback: remove the entry and the kind from the test; nothing else reads it.
