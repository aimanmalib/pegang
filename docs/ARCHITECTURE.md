# Architecture

Pegang is an agent for people who already hold tokenized stocks on Base. It reads public chain and market data, keeps a
history of every token's multiplier, shows a holder what their balance means in share-equivalents, records a notice when
something changes, and lets a holder take a free pass that cannot be transferred. It never trades, holds funds or gives
advice.

![Pegang architecture](../evidence/architecture.png)

Diagram source: `evidence/architecture.svg`; render with `node scripts/architecture/render.mjs`.

## Parts

| Part | Where | Job |
| --- | --- | --- |
| Engine and notice agent | `apps/api/src/engine/`, `apps/api/src/agent/`, process `apps/api/src/bin/agent.ts` | Token sync, multiplier history, pool prices, notice detection. Only writer of `pegang.db`. |
| Server | `apps/api/src/web/`, `v1/`, `pass/`, `inbox/`, `receipt/`, `club/`, process `apps/api/src/bin/api.ts` | Fastify: the web app, `/api/*` for the app, `/v1/*` public read API, feeds, share cards, sessions, receipt vouchers. |
| Web app | `apps/web/` | Vite + React + wagmi. EN and BM from `config/i18n/`. Wallets through EIP-6963 or the Coinbase Wallet SDK. |
| Contracts | `contracts/src/PegangAgent.sol`, `contracts/src/PegangPass.sol` | Notices on chain (hash + URL) and the holder pass. Foundry, Solidity 0.8.28. |
| Config and content | `config/`, `content/` | Addresses, RPC endpoints, selectors, limits, switches, UI text, API description files. |
| Deploy | `deploy/` | One image, two containers, own traefik router, `--status` and `--rollback`, uptime check. |

## Data flow

1. **Token list.** Every `limits.json engine.token_sync_interval_s` the engine reads the Coinbase tokenized-stocks API
   (`config/mainnet.json coinbaseApi`) page by page and stores each token with its first mint date (ADR 0004).
2. **Multiplier history.** For a new token the engine bisects archive blocks from `history_start_block` to find every
   multiplier change, then confirms each one with its `eth_getLogs` event from the logs endpoint (`rpc.logs`). After that it
   polls `multiplier`, `newUIMultiplier` and `effectiveAt` for all tokens in one `aggregate3` call every
   `engine.multiplier_poll_interval_s`. Every stored value carries its block number. Each change is classed as a
   distribution or a ratio change by `engine.dividend_like_max_pct` (ADR 0004).
3. **Prices.** Pool prices come from GeckoTerminal in batches (`engine.price_max_addresses_per_call`,
   `engine.price_max_calls_per_cycle`). A refusal (403 or 429) marks prices stale and pauses that host for
   `engine.price_stop_after_refusal_s` (ADR 0005).
4. **Notices.** After each multiplier poll the detector compares the new state with the last snapshot and records notice
   types 1 to 5 as canonical JSON documents with a `keccak256` hash (`/n/<id>.json`). Detection is idempotent per token,
   type and reference. Posting on chain needs the `flags.json notices_onchain` switch, the agent contract and the attester
   key; until then notices are recorded off chain only (ADR 0011). On Base Sepolia (testnet) each new notice from
   `sepolia.json noticesOnchainFromId` gets exactly one `post` transaction, journalled before the send and reconciled with
   the `Notice` logs after a restart (ADR 0037).
5. **Wallet lookups.** `/w/<address>` and `/v1/wallet/<address>` read balances at the head and at the archive block before
   each multiplier change, through a shared RPC queue that walks an ordered host list (`rpc.primary`, `rpc.fallbacks`, `rpc.archive`; ADR 0031). Archive balances are held in
   process memory for at most `limits.json lookup.archive_cache_s` and never written to disk (ADR 0019). Results are
   cached per address in memory for `lookup.cache_s` and limited per IP (`limits.json lookup`) (ADR 0005).
6. **Club page.** `/c/<symbol>` reads `clubSize` and `ClubJoined` logs from the pass contract and the token's holder count
   from GeckoTerminal with its update time (ADR 0015).

## Processes and storage

- One image, two commands (ADR 0007). `pegang-agent` is the only writer of `pegang.db`. `pegang-api` opens it read-only and
  writes only `sessions.db` (inbox sessions, ADR 0012). Each SQLite file has one writer.
- Both containers are `read_only`, have CPU and memory limits, publish no port and keep data on one host bind
  (`deploy/compose.yaml`). Public traffic reaches the server through Cloudflare and the project's own traefik router.
- The image is built from `git archive HEAD`, so untracked files never reach it. `deploy/deploy.sh --rollback` runs the
  previous image.

## Chain

- `PegangAgent` holds the list of covered tokens and the notice log. Only the attester key can post a notice; the owner can
  list, unlist and change the attester. `renounceOwnership` is disabled (ADR 0009).
- `PegangPass` is an ERC-5192 pass that cannot be transferred. Minting is free and checks the holder's token balance in the
  contract itself. `collect` accepts an EIP-712 voucher signed by the attester for one distribution the holder held at the
  block before it (ADR 0013). Receipts record a fact; they move no value.
- Neither contract is `payable`, has `receive` or `fallback`, uses `delegatecall` or `selfdestruct`, or takes tokens.
- Transactions that go through the site carry the builder code as a data suffix (`config/mainnet.json builderCode`).
- Until the contracts are deployed, the pass, inbox and receipt flows are tested on a local anvil chain
  (`scripts/anvil-local.sh`) and stay off in production through `config/flags.json`.

## Trust and limits

- Public, documented sources only: public Base RPC endpoints, the Coinbase API, GeckoTerminal and the Base builder codes API.
  A 403, 429 or challenge pauses that host; there is no retry around it.
- Every number on a page has a "where this comes from" note with its source and block or time.
- Project wallets are listed in `config/mainnet.json internalWallets` and excluded from every count.
- Inbox sessions use EIP-4361 with a single-use nonce bound to the address and domain. Only a hash of the session token is
  stored (ADR 0012).
- The attester key reaches the server only as a run-time environment value; the server ignores a key whose address is not
  the configured attester. `docs/SECURITY.md` covers key loss, owner powers and what Pegang does not do.
- Text, limits, switches and addresses live in `config/` and `content/`; the code reads them and stores none.

## Tests

- `scripts/gerbang-ujian.sh` runs lint, typecheck, the vitest suites, i18n parity, the forbidden-phrase test, the web build
  and `forge test` with coverage. CI runs it on every change.
- Engine tests replay recorded RPC answers for three real tokens at exact blocks (`evidence/vectors.json`).
- The receipt vector in `contracts/test/fixtures/receipt-vector.json` is checked by both vitest and Foundry.
- Browser checks (`e2e/`) run Chromium at 1440 px and WebKit at iPhone 13 and 320 px, in EN and BM.

## Decisions

Each open choice the plan left is recorded in `docs/decisions/` (ADR 0001 to 0015).
