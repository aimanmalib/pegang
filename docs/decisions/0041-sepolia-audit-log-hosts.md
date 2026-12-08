# 0041 Base Sepolia audit reads logs through an ordered host list

Date: 2026-12-08 · Status: accepted · Slice: SP5 fix

## Context

`scripts/chain/audit-sepolia.mjs` (SP4b, SP5) reads the mirror contracts' logs from `deployBlock` to the head. After the
`log_page_blocks` change to 200 (ADR 0037 amendment; `sepolia.base.org` refuses wider ranges) the read became one request per
200 blocks per contract, one at a time. Measured 8 Dec 2026 from this host: about 130 000 blocks after `deployBlock`, so about
1 300 requests, and the run passed the 240 s the project gate allows. Running pages side by side did not help: `sepolia.base.org`
answers at most 25 requests a second (JSON-RPC error -32007, also inside a batch), so 6 or 12 pages in flight both took about
90 s, and the time grows with every block.

Measured the same day: `base-sepolia-rpc.publicnode.com` answers `eth_getLogs` over 50 000 blocks; `base-sepolia.drpc.org`
refuses ranges over 100 blocks on its free plan. The mainnet side already reads logs through publicnode (ADR 0001, 0031).

## Decision

- `config/sepolia.json logRpcs`: log hosts in order, each with the widest range it accepts: publicnode 50 000 blocks, then
  `sepolia.base.org` 200 blocks.
- The audit reads both contracts completely through the first host. A host that fails or answers another chain id passes the
  whole read to the next host; pages from two hosts are never mixed. The output names the host used (`rpc`).
- Pages through one host run with at most `limits.json sepolia_stats.audit_concurrency` in flight per contract, in block order.
- `--rpc URL` still reads through that one host with `--page` or `agent.log_page_blocks`.
- The API's own index (ADR 0038) and the notice reconcile (ADR 0037) are unchanged: they read small ranges from a stored block.

## Consequences

- The audit takes about 27 s from this host and grows by one request per 50 000 blocks.
- If publicnode refuses or limits the host (house rule D11: stop using that host), the audit falls back to `sepolia.base.org`
  and is slow again; removing publicnode from `logRpcs` is the way back.
