# 0001: Read-only spike, RPC split for logs, corporate-action logs

Date: 2026-11-15 · Status: accepted

## Context

PRD 4.2 lists chain facts measured before work started. The spike (`scripts/spike/spike.mjs`) re-measures them
with public endpoints only and records the raw answers (`evidence/fixtures/`) so engine tests run offline.

## Findings (block numbers and values are in `evidence/vectors.json`)

- `chainId` 8453; the NVDAc precompile code is `0xef`; `decimals()` is 8; every selector in PRD 4.2 matches the
  keccak of its signature (checked in code with viem).
- One Multicall3 `aggregate3` call read `multiplier()` for every minted token in the same block with no failures,
  and a second one read `balanceOf` and `balanceOfUI` for a holder: contracts can read the precompile.
- Coinbase API: 358 records over 4 pages, 72 with `first_mint_date`, 12 with `nav_price`; `/chains` addresses match.
  The API `multiplier` is a float; the engine must use the onchain WAD value.
- Vectors (first change of the multiplier, found by bisection over archive `eth_call`): NVDAc block 52,041,960,
  PMc block 53,116,034, SANc block 53,559,803. Each token changed once since its first block.
- In every change block the token emits, in one transaction: a log with topic0 `0xccebf821…` carrying three strings
  (an action id, a kind such as `Cash Dividend`, and a URL under
  `https://api.coinbase.com/v1/tokenized-stocks/corporate-actions/<id>`), then `MultiplierUpdated`, then
  `UIMultiplierUpdated`, then a log with topic0 `0x96d64daf…` carrying the action id. The names `CorporateAction` and
  `CorporateActionId` in `config/mainnet.json` are our labels; the official event names are not published.
- PMc moved from 1.0 to 1.5588 while its log says `Cash Dividend`. A size-only rule would call this a ratio change.

## Decisions

1. Archive state reads use `https://mainnet.base.org`. `eth_getLogs` answers HTTP 429 there for this client, even for a
   single block, so log reads use `https://base-rpc.publicnode.com` (`rpc.logs` in `config/mainnet.json`).
   `base.drpc.org` served old single-block logs but rejected recent ranges, so it stays a head-only fallback.
2. The RPC client spaces calls (400 ms) and honours a 429 with at most three bounded waits, then stops for that host.
   A 403 stops at once. No proxies, no rotating endpoints to get around a limit.
3. The engine (P1a) records the corporate-action kind and URL with each change and shows it as the source. The size
   classifier (`dividend_like_max_pct`) stays as the PRD says; PMc is kept as a test case where the two disagree.
   Wording on the page describes what changed, not what it means for a holder.
4. Holder addresses used to prove the Multicall3 read and unrelated Transfer logs are removed from the fixtures.
5. `viem` is added to the root `package.json` now; P0d turns the root into the pnpm workspace.

## Rollback

Delete `scripts/spike/` and `evidence/fixtures/`; `config/mainnet.json` keeps the PRD values either way.
