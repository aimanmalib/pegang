# 0071 A builder reply replaces the wallet reply; paid or refusing MCP directories are skipped

Date: 2026-12-11. Status: accepted. The mcp.so line is superseded by 0072: mcp.so also has a free review path.

## Context

The round 5 review (J5d) asks for more reach to people who already hold tokenized stocks: a short builder note (T8) used in
replies and partner Telegram groups, listings in more MCP directories (PulseMCP, mcp.so, x402 Bazaar), and a measured count
of outside wallets before the forms are sent. T8 as written is 265 characters as X counts them; replies are capped at
`distribution.maxChars` (240). Every partner Telegram group in `distribution.telegram.communities` already has its one
Pegang message in `docs/bip/log.json`, so T8 has no Telegram group to go to.

## Decision

- `config/bip.json distribution.replyTemplates` replaces `wallet` with `builder`: T8 shortened to 240 characters (no
  company name, same facts: the event, the home page, share units, the block, read only, no wallet connection, feedback
  welcome). The plan's gate allows at most three reply templates, and `wallet` said the same thing without the event or the
  request for feedback. `builder` has no symbol and does not need the live pass, so phrase-only posts get it and symbol posts
  rotate through all usable templates. The daily quota (`repliesPerDay`, 5) is unchanged and covers every template together.
- `wallet` moves to `distribution.retiredTemplates` with its text and date, because one reply already sent used it; the log
  check accepts it, and `reply` never fills a retired template.
- No new Telegram message: no group is left without its Pegang message, and the one-message rule stands.
- `evidence/mcp-directories.md`: mcp.so is skipped (only a paid USD 69 listing), PulseMCP is skipped (HTTP 403 on
  2026-12-11; submissions paused on 2026-12-09), x402 Bazaar is skipped (needs a Coinbase Developer Platform key; no account
  is created). Smithery stays skipped.
- Outside wallets are measured, never produced: `scripts/chain/audit-sepolia.mjs --json` at 2026-12-11 15:53 UTC gives
  `distinctUsers` 0 with project wallets excluded, and the form fills from that file as it is.

## Consequences

The 10 outside wallets the review hoped for are not reached by this change; the number in the form stays the measured one.
Undo: move `wallet` back into `replyTemplates` in place of `builder`.
