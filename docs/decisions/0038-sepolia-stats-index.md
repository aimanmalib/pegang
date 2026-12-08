# 0038 Base Sepolia counts on /stats from an incremental log index

Date: 2026-12-08 · Status: accepted · Slice: SP5

## Context

KP24 asks `/stats` and `/v1/stats` to show distinct users (wallets with a Holder Pass or an active follow, project wallets
excluded) as the main user figure, agent notices apart as agent work, and explorer links for every contract and project wallet,
with the same figures as `scripts/chain/audit-sepolia.mjs`. The audit script rescans every log from `deployBlock` in pages of
200 blocks (the public `sepolia.base.org` limit). Doing that per request would cost hundreds of RPC calls within days.

## Decision

- The API keeps an index of the mirror contracts' `Notice`, `PassIssued`, `Followed` and `Unfollowed` logs in its own SQLite
  file (`sepolia-index.db`, public log data only) with a cursor. A timer (`limits.json sepolia_stats.sync_s`) reads at most
  `max_pages_per_sync` pages of `agent.log_page_blocks` blocks up to the head less `confirm_blocks`. A page and its cursor move
  in one transaction. A new deployment (other agent or pass address) clears the index.
- Counts are SQL over the stored rows, written apart from the audit script's in-memory `summarize()`. Two independent sources:
  a unit test compares them over 40 generated event sets, and the anvil test compares the API index with the script on the
  same chain after real relay transactions.
- `/api/stats` carries `sepolia` (null when not configured); `/v1/stats` carries it only when configured, so the response
  without Sepolia is unchanged. `catchingUp` is true while the index is behind the head.
- Explorer per chain id lives in `config/sepolia.json explorers` (project wallets span Base, Base Sepolia and Sepolia).
- Pass metadata: `tokenURI` is `baseURI + id` with no extension, so `/api/pass/sepolia/<id>` is served with and without
  `.json`, plus `contract.json`; every name carries the testnet label and the image is the site link preview card.
- `deploy/deploy.sh` reads the Sepolia attester key from `PEGANG_SEPOLIA_KEY_FILE` (host value, 0600) and passes it to both
  containers as run-time environment only.

## Undo

Set the flags back to false in `config/flags.json` and deploy; delete `sepolia-index.db` to rebuild the index from the chain.
