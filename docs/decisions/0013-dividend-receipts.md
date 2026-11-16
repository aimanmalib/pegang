# 0013 Dividend receipts: vouchers, shared vector, collect from the inbox

Status: accepted (P3c, 2026-11-16)

## Context
PRD 4.3.2 fixes the on-chain side: `PegangPass.collect(token, updateBlock, shareDeltaE18, deadline, sig)` checks an
EIP-712 `Receipt` signed by `agent.attester()`. PRD 4.7 asks for `POST /v1/receipt` (wallet session, a voucher per
"distribution" with `raw_i > 0`, deadline 24 hours) and 4.8 for a "Collect receipts" button. K5 makes the route the kill
switch. The PRD does not say how `shareDeltaE18` is scaled, which distributions are listed, where the button lives, how
the API holds the attester key, or how the API signature is proven equal to what the contract checks.

## Decision
- `shareDeltaE18 = raw_i x (after_i - before_i) / 10^8`, rounded down: `delta_i` of PRD 4.4.5 scaled by 1e18. A change
  that does not raise the multiplier signs 0. Ratio changes are never receipts.
- The list is every distribution on a token in the wallet's pass (all history the engine holds), newest first, capped by
  `limits.json receipt.max_receipts`, skipping `raw_i = 0`. Receipts already collected on chain (`collected()` read) are
  reported without a new signature. Deadline = request time + `receipt.deadline_s`.
- `POST /v1/receipt` uses the inbox session cookie, requires the site Origin, is limited per IP
  (`receipt.per_ip_per_minute`) and answers `no-store`. It is registered only when `flags.inbox` and `flags.receipts` are
  on and a signer exists; `/api/meta` reports `receipts`. `flags.receipts` is off until P2d.
- Production signer: `PEGANG_ATTESTER_KEY` from the container environment at run time, accepted only when it derives the
  attester address in `config/mainnet.json`; never logged or returned. P2d adds the variable to the deploy environment.
  Browser tests sign with anvil's unlocked attester account through `eth_signTypedData_v4`, so no key is in the repo.
- Shared vector `contracts/test/fixtures/receipt-vector.json`, key = `keccak256(keyLabel)` (test only). Vitest signs it
  with viem and must match digest and signature byte for byte; Foundry etches PegangPass at the vector address, collects
  it, and checks that another chain, another contract, another holder and another amount revert.
- The button lives in `/inbox` (the wallet is signed in there); the pass success step links to it while receipts are on.
  Each receipt is one `collect` transaction from the wallet, with the builder-code data suffix.

## Rollback
Set `flags.receipts` to false (route gone, button hidden). Vouchers already signed expire after `deadline_s`.
