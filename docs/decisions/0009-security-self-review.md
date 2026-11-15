# 0009 Security self-review: renounceOwnership disabled, extra hostile-input tests

Date: 2026-11-15 · Status: accepted

## Context
PRD 4.14 asks for a written self-review of the contracts before mainnet and limits owner powers to `setAttester`,
`unlist` and `setBaseURI`. OpenZeppelin `Ownable2Step` also exposes `transferOwnership`, `acceptOwnership` and
`renounceOwnership`. If ownership were renounced, a leaked attester key could never be replaced, so the stated
recovery path (`setAttester`) would be lost for good.

## Decision
- Override `renounceOwnership` in `PegangAgent` and `PegangPass` to revert with `RenounceDisabled`. Two-step transfer
  stays, so the owner key can still be rotated.
- Add tests found missing during the review: owner cannot move or burn a holder pass, two-step transfer on both
  contracts, `unlist` leaves holders untouched, a listed token whose `balanceOf` tries to write state fails cleanly
  inside the `staticcall` (with a control showing the same callback succeeds outside it), high-s malleated receipt
  signatures are refused, and a zero attester accepts no receipt.
- The review and its checklist live in `docs/SECURITY.md`, each item mapped to enforcing code and tests.

## Consequences
- Contracts are not yet deployed, so this changes no live address.
- Rollback: drop the override; nothing else depends on it.
