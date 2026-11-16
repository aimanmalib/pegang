# 0012 Inbox: wallet sessions and personal briefings

Status: accepted (P3b, 2026-11-16)

## Context
PRD 4.6.3 and 4.8 ask for `/inbox`: personal briefings for Holder Pass holders on notices of kinds 2-5, a session from an
EIP-4361 style wallet signature with an `HttpOnly` cookie for 7 days, notification settings and "delete my data". PRD 4.14
asks for single-use nonces, a bound domain and a separate session store. The PRD does not say who writes the sign-in
message, how cross-site writes are refused, which notices a holder is briefed on, or whether briefings are stored.

## Decision
- The server writes the whole EIP-4361 message (`viem/siwe`): domain and URI from `limits.json web.public_url`, chain from
  `config/mainnet.json`, a fresh nonce stored with the address it was issued to, expiry `inbox.nonce_ttl_s`. The wallet signs
  that text. On sign-in the nonce is deleted first (single use whatever the outcome), then domain, URI, chain, version,
  times and the issuing address are compared, then the signature is checked through the chain client
  (`publicClient.verifyMessage`), so smart contract wallets (ERC-1271, ERC-6492) work as well as plain accounts.
- Sessions live in `sessions.db`, a SQLite file of its own next to the API cache. Only the sha256 of the 32-byte random
  token is stored. Cookie: `HttpOnly; SameSite=Strict; Path=/; Secure` (Secure when the origin is https), lifetime
  `inbox.session_days`. Open nonces are capped (`max_open_nonces`) and nonce requests are limited per client IP.
- Writes (`POST`, `PUT`, `DELETE` under `/api/session` and `/api/inbox`) must carry `Origin` equal to the site origin;
  browsers always send it on such fetches, so a cross-site form or script is refused (403) on top of SameSite=Strict.
- Briefings are computed when the inbox is read, not stored: notices of the kinds the holder keeps on (`inbox.kinds`
  narrowed by their settings), on tokens in their pass (`clubsOf`), within `inbox.lookback_days`, where their `balanceOf` at
  the notice block is above zero (head block for kind 5, which has no block). The pass date does not limit them: a new
  holder sees the recent notices on their tokens. Numbers are balance x multiplier only; the text comes from the language
  files and is shown in the briefing language from the settings.
- "Delete my data" removes the settings, every session and any open nonce for the address. On-chain records stay.
- `flags.inbox` is off until the Holder Pass is on chain (P2d); without a pass there is nobody to brief. The routes are not
  registered and the nav link is hidden while it is off. The preview server turns it on in local-chain mode for tests.

## Consequences
- No stored briefing history: a notice older than the lookback no longer shows. Telegram delivery (S2) will need a sent log.
- Each inbox read costs one archive `balanceOf` per notice on first read; results are cached in the API cache database.

## Rollback
Set `flags.inbox` to false (routes and link disappear); delete `sessions.db` to drop every session and setting.
