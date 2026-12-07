# 0029: Base Sepolia mirror contracts

Status: accepted (2026-12-07, SP1)

## Context
The deployer wallet on Base mainnet has no gas, so the contracts cannot go live there for now. The event rules say testnet submissions
are not judged less favorably. The tokenized stocks Pegang watches exist on Base mainnet only: on Base Sepolia their addresses hold no
code, so `list` reverts with `NoCode`, and `mint` would revert with `NoBalance` because nobody holds them there. Holders also have no
testnet ether and should not need any.

## Decision
- One source, two modes fixed at construction. `PegangAgent` and `PegangPass` keep their mainnet behaviour and constructors unchanged.
  `PegangAgentMirror` and `PegangPassMirror` inherit them and override one internal pure function, `_mirrorMode()`, which sets the
  immutables `requireCode` (agent) and `mirror` (pass). A virtual hook was chosen over a constructor flag so every existing test and the
  mainnet deploy path stay byte-for-byte the same at the call site.
- Mirror agent: `list` skips the code check. Listing rights are unchanged (attester or owner).
- Mirror pass: `mint`, `join` and `collect` revert with `MirrorMode`. The attester relays instead: `mintFor(holder, tokens, mainnetBlock,
  consentHash)`, `joinFor(...)` and `collectFor(holder, token, updateBlock, shareDeltaE18, deadline, sig)`. The balance is checked off
  chain on Base mainnet at `mainnetBlock`; `consentHash` is keccak256 of the public consent document (the holder's signed sign-in
  message, balances and block), emitted in `PassIssued` / `ClubsJoinedFor`. `collectFor` still verifies the attester's EIP-712 receipt
  signature, so a testnet receipt is the same signed document as a mainnet one.
- On mainnet the relay functions revert with `NotMirror`, even from the attester. `Deploy.s.sol` deploys the mirror pair only when
  `PEGANG_MIRROR` is exactly `1`, and refuses on chain id 8453.
- Invariants for the mirror mode (one pass per holder, club size equals members, only the attester relays, receipts once) run in their
  own handler; the mainnet invariant suite is untouched.

## Consequences
The Sepolia attester key holds more power than the mainnet one (it can issue passes for any address); `docs/SECURITY.md` states this
and the recovery path. The attester pays testnet gas for every pass, club and receipt, so the API needs per-day limits and must refuse
project wallets (SP4a). If ether for mainnet arrives, the mainnet pair is deployed from the same source with `PEGANG_MIRROR` empty.
