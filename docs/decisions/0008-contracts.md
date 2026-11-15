# 0008 Contracts: open details of PegangAgent and PegangPass

Date: 2026-11-15 · Status: accepted

## Context
PRD 4.3 fixes the storage, functions, events, EIP-712 receipt and invariants of `PegangAgent` and `PegangPass`. It leaves
open a handful of edge cases and how deploy and local test chains are scripted.

## Decision
- Balance check uses a low-level `staticcall` to `balanceOf(address)`. A token that reverts, or returns fewer than 32
  bytes, fails with `NoBalance(token)` instead of bubbling an undecodable revert. This also works for B20 precompiles
  whose code is the single byte `0xef` (tested with `vm.etch` plus a mocked call).
- Listing a token that is already listed reverts (`AlreadyListed`), so `Listed` events stay one per token. `unlist`
  keeps existing club memberships; `mint` and `join` refuse unlisted tokens; `leave` always works.
- `post` with kind 6 requires `token == address(0)`; kinds outside 1 to 6 revert.
- A holder can be in at most 72 clubs (`MAX_CLUBS`), matching the `clubsOf` bound; 32 tokens per `mint`/`join` call,
  40 per `listMany`. These are contract constants because the contracts are immutable; off-chain code reads them from
  the contract rather than duplicating them.
- `burn` leaves every club, then burns. A wallet may take a new pass later (new token id); `totalPasses` counts live
  passes, `minted` counts all ever minted.
- `collect` takes the signer from `agent.attester()` at call time, so rotating the attester invalidates receipts signed
  by the old key. Signature checks use `tryRecover` and revert with `BadSignature` for malformed, wrong-signer,
  wrong-holder, wrong-contract and wrong-chain signatures.
- `tokenURI` is `baseURI + tokenId` (as PRD 4.3.2); `contractURI` is `baseURI + "contract.json"`.
- Locked: ERC-5192 `locked` is true for every live pass and reverts for unknown ids (ERC-721 convention).
- `script/Deploy.s.sol` shares `_deployAll` with `script/DeployLocal.s.sol`: agent, pass, `setAttester`, then
  `listMany` in batches of `MAX_LIST_BATCH`. The broadcasting key is passed to forge on the command line; env holds only
  public addresses, the base URI and the token list path (`{"tokens": [...], "symbols": [...]}`).
- `scripts/anvil-local.sh` starts anvil on a chosen port, deploys three mock B20 tokens and the contracts from anvil's
  unlocked dev accounts (no keys read), simulates a holder mint and a no-balance revert, writes
  `contracts/cache/local/anvil.json`, optionally runs a command, and stops anvil by PID.

## Consequences
- Line coverage of `contracts/src` is 100 percent; the repo gate requires `limits.json gate.contractLineCoverageMinPct`.
- Rollback: contracts are immutable. A fix means deploying v2 and pointing `config/mainnet.json` at it; the old
  contracts stay readable.
