# 0048 Showcase message as one reply under our own submission post

Date: 2026-12-09. Status: accepted.

## Context
The Quest page's Project Showcase section did not list Pegang on 9 Dec (`showcase.mjs`: listed false, 132 projects). The plan asks for one
message to the organisers without a DM, an endorsement claim or a request for votes.

## Decision
- `config/bip.json showcase.message` holds the text with a `{postUrl}` placeholder; `node scripts/bip/showcase.mjs message` fills it from
  `submissionPost.url` and checks it with the same rules as distribution replies (`checkText`: X weighted length, only `@buildonbase`,
  no claim, stale number, incentive or full address). Exit 1 = held.
- It is sent once, by the hand lane, as a public reply under our own submission post. The text is never edited by hand.
- `docs/bip/log.json` accepts at most one entry of kind `showcase`, whose target is the submission post and whose url is on the project
  account (`distribution.test.mjs`).

## Consequences
The first draft said "read-only agent", which the claim pattern `only (agent|tool|app|one)` refuses; the text was reworded rather than
the pattern loosened. Rollback: drop `showcase.message`; nothing else reads it.
