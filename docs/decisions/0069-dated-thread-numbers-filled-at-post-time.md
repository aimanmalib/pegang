# 0069 Dated build-in-public thread: numbers filled at post time

Date: 2026-12-11. Status: accepted.

## Context

The 12 Dec main Pegang post is a dated six-post thread. Its last post carries three live numbers (tokens read,
notices, Base Sepolia users). The thread is published by the owner's hand lane hours after it is written, so numbers
typed in today would be stale by then. `/v1/stats` has the notice count and the Base Sepolia user count but not the
token count; `/api/stats` (the source the daily post already reads) has all three. `config/bip.json rules.maxThread`
is 3 and belongs to the daily post templates.

## Decision

- `scripts/bip/thread.mjs` fills `{name}` placeholders from the existing `config/bip.json measures` (one `/api/stats`
  read with `x-pegang-measure: 1`), splits the posts on `thread.separator`, and checks each post with the same rules as
  the daily post: X length per post, forbidden phrases, claim and stale-number patterns, incentive and build-method
  patterns, and both required tags on the last post. It writes the filled file only when all checks pass (exit 0).
- New measure `holders` = `sepolia.distinctUsers` (project wallets already left out by the API).
- `thread.zeroOnly` lists measures whose wording assumes 0 ("Still 0 holders using it on chain"). Any other value
  stops the post (exit 1) so a false sentence is never published; the text is then rewritten by hand.
- Thread length has its own limits (`thread.minPosts`, `thread.maxPosts` = 6); `rules.maxThread` stays for daily posts.

## Consequences

- The lane runs the filler right before posting and retries later on exit 1. Fixture tests in
  `scripts/bip/thread.test.mjs` cover a missing number, a non-zero zeroOnly value, per-post rules and the CLI.
- Undo: delete `thread` and `measures.holders` from `config/bip.json` and the two script files; nothing else reads them.
