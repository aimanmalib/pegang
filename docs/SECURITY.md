# Security

Pegang is a read-only agent for existing holders of tokenized stocks on Base, with two small contracts:
`PegangAgent` (token registry and notice log) and `PegangPass` (free, non-transferable holder pass and dividend
receipts). This file covers the contracts, the keys, the public API and web app, wallet sessions and privacy.

This is a written self-review by the builder. It is not an external audit, and Pegang makes no claim of being audited.

## What Pegang does not do

- It does not trade. There is no swap, no buy or sell button, no order routing and no link to a trading venue.
- It does not hold anything. Neither contract has a `payable` function, a `receive` or `fallback` function, or any
  transfer of tokens. No function moves value. Holders never approve Pegang to spend anything.
- It does not issue a token, sell anything or take royalties. The pass is free and cannot be transferred or sold.
- It does not give advice. No ratings, price targets, forecasts or suggestions to buy, sell or hold.
- It does not claim rights. A pass records that an address held a nonzero token balance when it joined; it is not a
  share, a vote or any relationship with the issuer, Coinbase or Base.
- It does not upgrade. There is no proxy, no `delegatecall` and no `selfdestruct`. A fix means a new deployment.

## Contract scope

| Contract | Source | Owner powers | Attester powers |
|---|---|---|---|
| `PegangAgent` | `contracts/src/PegangAgent.sol` | `setAttester`, `unlist`, `list`/`listMany`, two-step ownership transfer | `list`/`listMany`, `post` |
| `PegangPass` | `contracts/src/PegangPass.sol` | `setBaseURI`, two-step ownership transfer | signs receipts checked by `collect` (no transaction) |
| `PegangAgentMirror`, `PegangPassMirror` (Base Sepolia only) | same files | as above | as above, plus `mintFor`, `joinFor`, `followFor`, `collectFor` (see below) |

Ownership uses OpenZeppelin `Ownable2Step`. `renounceOwnership` is disabled in both contracts (it reverts with
`RenounceDisabled`), because a contract without an owner could never replace a leaked attester key
(`docs/decisions/0009-security-self-review.md`).

The owner cannot move, burn or alter a holder's pass or club memberships. `unlist` only stops new joins for that
token; existing memberships stay.

## Keys and what a leak means

Two keys exist, both generated on the host and never stored in the repository, image, logs or browser code.

**Attester key leaked** (hot key used by the agent container). Until it is replaced, whoever holds it can:

- post false notices for listed tokens and false weekly reports;
- list any contract that has code, so a fake "club" can appear on chain (joining it still needs a balance of that
  contract, and the site only shows tokens from the Coinbase token list);
- sign false dividend receipts. A receipt moves no value; it only increments `receiptCount` and emits an event.

It cannot touch passes, move tokens or take funds; there are none.

Replacement steps:

1. Owner calls `PegangAgent.setAttester(newKey)`. From that block, every signature by the old key fails in
   `collect` and the old key can no longer post or list.
2. Owner calls `unlist` for any contract listed by the leaked key.
3. Update the attester entry in the host secrets file and restart the agent container.
4. Notices posted with the old key after the leak can be told apart: their `dataHash` does not match any canonical
   document Pegang serves. Legitimate receipts that were signed but not collected are signed again with the new key.

Setting the attester to `address(0)` is the emergency stop: posting, agent listing and every receipt are refused.

**Owner key leaked** (deployer key, used only by the deploy script). The holder could do everything above (by setting
an attester), change the metadata base URI and transfer ownership to itself. It still cannot touch passes or tokens.
Recovery is a new deployment and pointing `config/mainnet.json` at it; the old contracts stay readable.

## Base Sepolia mirror mode (testnet only)

The tokenized stocks exist on Base mainnet only. On Base Sepolia their addresses hold no code, so the same source is
also deployed as `PegangAgentMirror` and `PegangPassMirror` (`docs/decisions/0029-sepolia-mirror.md`). The mode is
fixed at construction and cannot be switched later. In mirror mode:

- `list` accepts addresses without code (attester or owner only, as on mainnet).
- `mint`, `join` and `collect` revert with `MirrorMode`. Passes and clubs are written through `mintFor` and `joinFor`, and
  token follows through `followFor`, each on an EIP-712 grant signed by the attester (`docs/decisions/0030-signed-grants.md`).
  The API signs a pass grant only for a holder whose Base mainnet balance it checked at a numbered block after the holder signed
  a sign-in message. `mintFor` and `joinFor` record that block and `consentHash`, the keccak256 of the public consent document,
  so anyone can check the grant against the holder's own signature.
- Any account can submit a grant (the project relayer is the Sepolia attester key; no other key exists). A grant expires at its
  `deadline` (`GrantExpired`), works once (`usedGrant`, `GrantUsed`) and fails for any signer but the current attester
  (`BadGrant`). Changing the attester invalidates every unused grant signed by the old key.
- `collectFor` is still attester only and still requires a receipt signature by the attester for that exact holder, token and
  update block.

This gives the attester more power on the testnet than on mainnet: a leaked Sepolia attester key could sign grants that
issue passes, add clubs and set follows for any address, and record receipts. Testnet passes carry no value and the holder can still `leave` or
`burn`. The response is the same as above (`setAttester` by the Sepolia owner), and passes issued after the leak are
told apart because their `consentHash` matches no consent document Pegang serves. The mainnet contracts refuse
`mintFor`, `joinFor`, `followFor` and `collectFor` with `NotMirror`, even with a valid attester signature, and the deploy script refuses to
deploy the mirror contracts on chain id 8453.

## Wallet sessions and the inbox

- Sign-in signs a server-written EIP-4361 message: domain and URI are the site's own, the chain is Base, the nonce is
  single-use (deleted before any other check), expires after `limits.json inbox.nonce_ttl_s` and is tied to the address it
  was issued to (`apps/api/src/inbox/session.ts`; tests `apps/api/test/inbox/inbox.test.ts`).
- The session token is 32 random bytes in an `HttpOnly; SameSite=Strict; Secure` cookie; only its sha256 is stored, in
  `sessions.db`, apart from the engine data. Writes need `Origin` equal to the site origin.
- Signing in is not a transaction and approves nothing; the message says so.
- "Delete my data" removes settings, sessions and open nonces for the address. On-chain records cannot be removed.
- Rollback: `flags.inbox` false, or delete `sessions.db`.

## Public API and web app

- **Inputs are an address or a symbol, nothing else.** Wallet routes reject anything that is not a 20-byte hex address
  (`viem` `isAddress`); token routes look the symbol up in the token table; numeric query values are matched against a
  fixed pattern. No route takes a URL, a file or free text from the visitor. The one exception is Tanya Pegang
  (`POST /v1/ask`, same origin only): it takes a short question with a length cap and a daily cap per IP from `config/limits.json`
  `ask`, and the text goes only to the language model. The model's tools take an address
  (checked with `isAddress`) or a symbol, like the routes above (ADR 0016, ADR 0021).
- **The server never fetches a URL a visitor supplies.** Outbound requests go only to addresses fixed in
  `config/mainnet.json`: Base RPC endpoints, the Coinbase tokenized stock list and GeckoTerminal pool data.
- **Rate limits per client IP per minute** from `config/limits.json` (`lookup.per_ip_per_minute`,
  `api.per_ip_per_minute`, and the inbox and receipt limits). The client IP comes from `cf-connecting-ip` only when the
  connection itself comes from a Cloudflare address (`apps/api/src/web/client.ts`); otherwise the socket address is used.
- **Strict Content-Security-Policy** on every HTML page, from `config/limits.json` `web.csp`: scripts from the site only, no
  third-party scripts, no frames, `frame-ancestors 'none'`. The only outside origins the browser may call are the Base RPC
  endpoints the pass flow uses, listed in `connect-src`.
- **Wallet pages are not indexed**: `/w/<address>` sends `x-robots-tag: noindex`.
- **Secrets live in the runtime environment only.** The attester key reaches a container as an environment value when it
  starts. It is not in the repository, the image (`.dockerignore` excludes `.env*`, `state/` and `data/`), the logs or any
  browser code. Session tokens are random and only their sha256 is stored. Both containers run with a read-only root
  filesystem.

## Privacy

- **Wallet lookups are not written to disk.** Balances read for a lookup are held in the API process memory only, keyed by
  address, token and block: the computed position for `limits.json lookup.cache_s` seconds and past balances for
  `lookup.archive_cache_s` seconds (at most `lookup.archive_cache_entries` entries). A restart clears them. No database
  table, request log (`Fastify` logger off), timestamp or IP is kept for a lookup; the former on-disk balance cache is
  deleted when the API starts (ADR 0019). Rate limit counters are held in memory by IP for one minute and then dropped.
- **No third-party analytics** and no tracking pixels. The only cookie is the session cookie of a signed-in pass holder;
  the language choice is kept in the browser's own storage and never sent to the server.
- **Personal data held off chain** is limited to what a pass holder chooses to save: notification settings for their
  address and their session. "Delete my data" removes it. Telegram is not built, so no chat ids are held.
- **On chain data is public by nature.** A pass, club membership or collected receipt is visible to anyone and cannot be
  deleted by Pegang.
- **Public material** (video, posts, README, sample cards) shows only shortened addresses and names no holder.

## Known limitations

- **Balance is checked when joining, not continuously.** An address that borrows a token for one block can take a pass
  and join that club. A club membership is not removed when the balance later drops to zero. Club sizes on chain mean
  "addresses that held a nonzero balance when they joined"; Pegang's wallet pages read live balances.
- **Addresses, not people.** One person can hold several addresses and take several passes.
- **Forced ether.** No function accepts ether, but ether can still be forced into any address (for example by another
  contract's `selfdestruct`). It could never be withdrawn. Invariant tests cover every callable path, not forced
  transfers.
- **Listed tokens are trusted for gas.** The balance check is a `staticcall`, so a hostile token cannot change any
  state during it, but it can make the caller's transaction run out of gas. Only the owner or attester can list, and
  only tokens with code.
- **Receipts rest on the signer.** `collect` checks the pass, the deadline, the replay key `(holder, token,
  updateBlock)` and the attester signature. It does not check club membership or current balance; the agent is designed to sign
  only for addresses whose archived balance before the update was nonzero.
- **Notice URIs are untrusted text.** `post` stores any string. Clients treat it as text and verify `dataHash`
  against the document.
- **Precompile reads.** B20 tokens are precompiles. Whether a contract can read their balances is checked by a
  read-only simulation on mainnet before the pass is offered; if it fails, the pass is not launched.

## Self-review checklist

Each item names the code that enforces it and the tests that fail if it is removed. Test paths are under
`contracts/test/`. Line coverage of `contracts/src` is checked in the repository gate against
`config/limits.json` `gate.contractLineCoverageMinPct`.

| # | Property | Enforced in | Tests |
|---|---|---|---|
| 1 | No ether accepted, no value moved | no `payable`, `receive`, `fallback` (also checked by the project gate) | `PegangInvariant.t.sol:182` `invariant_noEther`; `PegangPass.t.sol:285`, `PegangAgent.t.sol:208` `test_rejectsEther` |
| 2 | One pass per address | `PegangPass.mint` `AlreadyHasPass` | `PegangInvariant.t.sol:138`; `PegangPass.t.sol:45` |
| 3 | Pass cannot be transferred or approved | `PegangPass._update`, `approve`, `setApprovalForAll` (`PegangPass.sol:178-190`) | `PegangInvariant.t.sol:178`; `PegangPass.t.sol:248`; `PegangSecurity.t.sol:56` (owner cannot move it) |
| 4 | Joining needs a listed token and a nonzero balance | `PegangPass._join`, `_hasBalance` (`PegangPass.sol:228`) | `PegangPass.t.sol:53`, `:59`, `:67`, `:76`, `:85` |
| 5 | Hostile token cannot change state during the balance check | `staticcall` in `_hasBalance` | `PegangSecurity.t.sol:92` with control `:104` |
| 6 | Club sizes match members | `_join`, `_leave`, `burn` | `PegangInvariant.t.sol:154`, `:165`; `PegangPass.t.sol:202`, `:218` |
| 7 | Bounded loops | `MAX_TOKENS_PER_CALL` 32, `MAX_CLUBS` 72, `MAX_LIST_BATCH` 40 | `PegangPass.t.sol:107`, `:175`; `PegangAgent.t.sol:112` |
| 8 | Receipt collected once | `collected[holder][token][updateBlock]` | `PegangInvariant.t.sol:187`; `PegangPassReceipt.t.sol:61` |
| 9 | Receipt signature bound to holder, contract and chain | EIP-712 domain and struct (`PegangPass.sol:119`) | `PegangPassReceipt.t.sol:38`, `:91`, `:102`, `:111`, `:129` |
| 10 | Only the current attester signs receipts | `agent.attester()` read at call time | `PegangPassReceipt.t.sol:120`, `:154` |
| 11 | Malformed, malleable or zero-signer signatures refused | `ECDSA.tryRecoverCalldata` | `PegangPassReceipt.t.sol:144`, `:164`, `:177` |
| 12 | Receipts expire | `deadline` check | `PegangPassReceipt.t.sol:71` (fuzz) |
| 13 | Only the attester posts; kinds 1 to 6; weekly report uses token zero | `PegangAgent.post` | `PegangAgent.t.sol:165`, `:173`, `:179`, `:187` |
| 14 | Only owner or attester lists; only contracts with code; no double listing | `PegangAgent._list` | `PegangAgent.t.sol:68`, `:74`, `:81`, `:106` |
| 15 | Owner powers limited and two-step | `Ownable2Step`; `renounceOwnership` disabled (`PegangAgent.sol:92`, `PegangPass.sol:143`) | `PegangAgent.t.sol:35`, `:142`; `PegangPass.t.sol:274`; `PegangSecurity.t.sol:14`, `:25`, `:44` |
| 16 | `unlist` does not touch holders | `PegangAgent.unlist` | `PegangSecurity.t.sol:73`; `PegangPass.t.sol:238` |
| 17 | Zero attester stops everything | `post`, `collect` | `PegangAgent.t.sol:200`; `PegangPassReceipt.t.sol:177` |
| 18 | No reentrancy path | `_mint` (not `_safeMint`), so no receiver callback; external calls are the immutable agent and a `staticcall` | `PegangSecurity.t.sol:92` |

## Reporting

Please report a problem privately through this repository's GitHub security advisories rather than a public issue.
