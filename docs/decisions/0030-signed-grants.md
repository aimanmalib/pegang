# 0030: Signed grants and token follows in mirror mode

Status: accepted (2026-12-07, TM1)
Supersedes: the attester-only `mintFor` and `joinFor` of ADR 0029. `collectFor` is unchanged.

## Context
In ADR 0029 only the attester could call `mintFor` and `joinFor`, so every testnet pass needed the attester as the transaction
sender. Two needs came after it: anyone (the holder, a smart wallet, another relayer) should be able to put an issued pass on chain,
and people who hold no stock tokens should be able to subscribe to a token's on-chain notices. Neither changes the mainnet contract.

## Decision
- `mintFor(holder, tokens, mainnetBlock, consentHash, deadline, sig)` and `joinFor(...same...)` take an EIP-712 `PassGrant`
  (`address holder, bytes32 tokensHash, uint256 mainnetBlock, bytes32 consentHash, uint64 deadline`) in the existing `Pegang`/`1`
  domain. `tokensHash` is keccak256 of the token addresses, each left-padded to 32 bytes, in call order (the EIP-712 encoding of an
  `address[]`). Any account can send it.
- `followFor(follower, token, on, consentHash, deadline, sig)` takes a `FollowGrant` (`address follower, address token, bool on,
  bytes32 consentHash, uint64 deadline`). `on = true` follows and needs `agent.listed(token)`; `on = false` stops following and is
  allowed after a token is unlisted, so nobody is stuck. State: `isFollowing[follower][token]`, `followerCount[token]`; events
  `Followed(follower, token, consentHash)` and `Unfollowed(follower, token)`. Following twice reverts `AlreadyFollowing`; stopping
  without following reverts `NotFollowing`. No pass and no balance are needed to follow.
- Checks, in this order so each failure has its own error: `deadline < block.timestamp` reverts `GrantExpired` (a grant is valid up to
  and including its deadline second); a digest in `usedGrant` reverts `GrantUsed`; a signer other than `agent.attester()` (or a
  malformed signature) reverts `BadGrant`. The digest is marked used before any state change. On the mainnet contract all three
  functions revert `NotMirror` before any check.
- A `PassGrant` used by `mintFor` cannot be used by `joinFor`: the digest is the same, so it is already marked used. A grant for one
  holder, token list, block, consent document or deadline does not verify for any other.
- `hashPassGrant` and `hashFollowGrant` are public views so the API can check its own encoding against the deployed contract.
- The builder-code suffix (ERC-8021) is the relayer's job, not the contract's (SP4a).
- No `payable`, no value moved, no new keys: the relayer is the existing `sepolia-attester` key.

## Tests
`contracts/test/PegangGrant.t.sol` (wrong signer, replay after burn or unfollow, expiry, mainnet mode, unlisted token, fuzzed random
signers), the SP1 tests in `PegangMirror.t.sol` moved to the grant form, and the mirror invariant handler: grants relayed by random
accounts, outsider-signed grants never succeed, the last good grant replayed never succeeds, `followerCount` equals the number of
`isFollowing` entries. Removing the used-grant check turns the replay tests red; removing the deadline check turns the expiry tests red.

## Consequences
A leaked Sepolia attester key can still sign grants for any address (as in ADR 0029), now with a deadline on each. Follows are a
public list of addresses that asked to be notified; the API must refuse project wallets and rate-limit grants (SP4a).
