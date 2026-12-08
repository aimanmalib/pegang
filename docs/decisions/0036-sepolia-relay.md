# 0036: Base Sepolia relay for passes, follows and receipts

Status: accepted (2026-12-08, SP4a)

## Context
On Base Sepolia (testnet) the mirror contracts accept `mintFor`, `joinFor` and `followFor` only with an EIP-712 grant signed
by the agent attester (ADR 0030, KP23), and `collectFor` only from the attester. Users should not need test ETH, a network
switch or a second chain in their wallet. Their token balances live on Base mainnet. Project wallets must never receive a
pass or a follow, and every transaction must carry the builder-code suffix (KP10).

## Decision
- The API relays. A wallet signs in with the existing EIP-4361 session (inbox), on the Base mainnet chain id; the session now
  keeps the signed message and signature (two columns added with `ALTER TABLE ADD COLUMN`, existing rows kept).
- `POST /v1/pass/sepolia` checks: not a project wallet (`config/sepolia.json projectWallets`, refused before any chain read),
  every token listed on the mirror agent, a balance above zero on Base mainnet at the head block, the day limits. Then it
  writes a consent document, signs a `PassGrant` and sends `mintFor` (no pass yet) or `joinFor` (only the clubs not yet held).
  Nothing new to add = `existing`, no transaction. `POST /v1/follow/sepolia` is the same for `followFor`, with no balance
  check (following is open to anyone) and a per-wallet day limit. `POST /v1/receipt/sepolia` reuses the receipt vouchers
  with the mirror domain and sends `collectFor`.
- Consent document = canonical JSON (keys sorted, no spaces) with the action, address, tokens, network, mainnet block and
  balances, and the sign-in message and signature. Its keccak256 is the grant's `consentHash`. Documents are public at
  `/pass/consent/<holder>.json` (newest), `/follow/consent/<address>-<token>.json` (newest) and `/api/consent/<hash>.json`
  (exact), with `x-robots-tag: noindex`.
- Each call is simulated first (a call that would revert costs nothing), then sent from the Sepolia attester account with the
  ERC-8021 suffix appended to the calldata. The job row is written as an intent before sending; the txid is written as soon as
  the node accepts the transaction, before waiting for it to be mined. A grant whose deadline (`limits.json
  relay.*.grant_ttl_s`) passed before sending is never sent. One request per wallet at a time (in-memory lock).
- Records live in `relay.db` (own file). No IP address is stored: per-IP day limits are counted in memory and reset on
  restart, which only makes the limit more lenient for that day. Global and per-wallet day limits count the jobs in the file;
  failed jobs do not count.
- Everything is behind `flags.sepolia_relay` (off) and needs `flags.inbox` plus the key `PEGANG_SEPOLIA_ATTESTER_KEY` in the
  API container, checked against `config/sepolia.json attester`; otherwise the relay stays off and logs why. SP5 deploys it.
- The web app reads `meta.relay`: `/pass` runs the Sepolia flow (connect on any network, sign in, pick tokens, the relayer
  records), and `/t/<symbol>` shows a follow button; the wallet libraries load only on those paths.
- Tests: offline unit tests with a fake chain (`apps/api/test/relay`), the same flows against the real mirror contracts on
  anvil (`apps/api/test-anvil`, in the gate after `forge build`), and the browser flow on anvil (`e2e/pass_flow.py` runs
  `e2e/pass_relay.py` when `PEGANG_MIRROR=1`).

## Not in this change
Pass metadata at `/api/pass/sepolia/<id>.json` (the mirror `baseURI`), `/stats` counts and the deploy are SP5. Notices on
chain are SP4b.

## Way back
Turn `flags.sepolia_relay` off: the routes are not registered and `/pass` returns to the mainnet flow.
