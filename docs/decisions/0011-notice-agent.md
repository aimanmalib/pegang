# 0011 Notice agent: detection, canonical documents, off-chain first

Status: accepted (P3a, 2026-11-16)

## Context
PRD 4.6.1-2 asks for a detector (kinds 1-5), a canonical JSON document per event with `dataHash = keccak256(bytes)`,
`PegangAgent.post` with the builder-code suffix, idempotency on (token, kind, reference), a daily cap with a warn, and feeds.
The contracts are not on mainnet yet (they wait for project funds), so nothing can be posted today. The PRD leaves open what
counts as "new", how references are formed, and what happens to notices recorded before posting is possible.

## Decision
- The detector runs after each multiplier poll inside `pegang-agent` and writes to the engine database (agent is the only writer).
- **Seed:** the first cycle stores a snapshot of every monitored token and makes no notices. What exists on day one is the
  baseline, not news. A token's first chain reading is also its baseline: a token known at the seed but read later gets no
  notice; a token that first appeared after the seed gets one kind 1 notice at that reading (with its creation block).
  Its earlier history never becomes kind 3 notices.
- **References:** kind 1 `minted`; kind 3 the change block; kind 2 and 4 `effectiveAt:newMultiplier` of the pending update;
  kind 5 the Coinbase API sync time. `UNIQUE(token, kind, ref)` makes recording idempotent.
- **Time of kinds 2 and 4:** judged at the reading's own time (`read_at`), never at the cycle clock, because the
  multiplier in the same row was read then. Snapshots keep the update scheduled on chain whatever its time. Kind 2 =
  new terms whose time is ahead of the reading (a replacement is one kind 2, not a kind 4 too). Kind 4 = the scheduled
  update was cleared on chain while its time was still ahead of the reading, with no multiplier change. An update that
  reached its time with no change yet is not withdrawn; it stays in the snapshot until the kind 3 change arrives. A
  reading without a time makes no kind 2 or 4.
- **Document:** keys sorted at every level, no whitespace, all values strings or null, token lower-case, `version: "1"`.
  `/n/<id>.json` serves the stored bytes unchanged and sends `x-data-hash`, so anyone can recompute the hash.
- **Status:** `offchain` (switch off when recorded), `queued` (switch on, waiting for the cap), `posted` (tx hash and onchain id).
  Notices recorded off chain stay off chain when the switch later turns on; only new notices are posted. Posting before the
  switch existed would date old events as new on chain.
- **Posting:** `noticeCycle` takes a `NoticePoster` (list before post for a token not yet listed, post, wait one confirmation,
  low-funds check against `limits.json agent.attester_min_notices`). The viem implementation is added with the mainnet deploy
  (P2d), where it can be tested against the deployed bytecode on anvil. Until then the agent passes no poster and ignores
  `notices_onchain` (it logs that posting is unavailable). Warns (`daily_cap`, `attester_low`, once per UTC day) are logged as
  `agent_warn` lines; forwarding them to the owner channel is part of P2d.
- Feeds: `/feed.json` (JSON Feed 1.1) and `/feed.xml` (RSS 2.0), English text from `config/i18n/en.json notices.*`. The web
  `/feed` page lists notices above the multiplier changes; `/n/<id>` shows one notice.

## Rollback
Remove the `onPoll` call in `apps/api/src/bin/agent.ts`; the notice tables are separate and can be dropped
(`agent_meta`, `notice_snapshot`, `notices`) without touching engine tables.
