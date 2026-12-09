# 0049 Partner support groups and the daily stats read

Date: 2026-12-09. Status: accepted.

## Context
The Quest page (`https://www.base.org/stocksmaxxing.md`, section "Support Groups", read once on 9 Dec 16:10 UTC) lists eight
partner Telegram groups. Only Bankr had our one community message. The page lists no Discord or Farcaster link, the owner has
no Farcaster account and no Discord sign-in is held, and no account is created for the Quest. The plan also asks for one
`/v1/stats` read a day from 9 to 12 Dec, made by the daily job. Writing into `evidence/` from a cron job would leave the
working tree dirty between builder sessions.

## Decision
- `config/bip.json communities` holds the eight invite links with their source and read time; `distribution.telegram.communities`
  lists all eight. The message is the same `distribution.telegram.text` (no incentive, no request to try), sent once per group by
  the hand lane, after it reads the group's description and pinned message. A group whose rules forbid project posts, that is
  read-only, or that refuses the join is skipped.
- `docs/bip/log.json` gains kind `skipped` {channel, reason, at}: one entry per channel left out, never also sent to
  (`distribution.test.mjs`). Farcaster `/base` (no account) and Base Discord (no login, no link on the page) are logged this way.
- `scripts/measure/stats.mjs <base> --out-dir <dir>` writes the read outside the repo (the daily job uses this);
  `stats.mjs --import <file>...` records such reads into `evidence/measured/` and `docs/MEASURED.md`, refusing a file not named
  after its own time or not written by `stats.mjs`, and skipping a read already recorded.

## Consequences
- Builder sessions run the import before committing, so each day's read is in git with its block number.
- Undo: set `distribution.telegram.communities` back to `["bankr"]`; groups already messaged stay in the log.
