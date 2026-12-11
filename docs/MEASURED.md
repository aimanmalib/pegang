# Measured

Generated from `evidence/measured/*.json` by `scripts/measure/`. Do not edit by hand.

## Wallet lookup, cold

Measured 2026-11-16T14:33:24.149Z at Base block 58245271 by `scripts/measure/wallet-lookup.mjs` against the public site https://pegang.sasateguh.com (through Cloudflare, from the host).
Engine had read 72 tokens. Sample: recipients of Transfer logs over the last 3000 blocks, most distinct tokens first. Each wallet was looked up once (cold unless noted).

| Sample | Lookups | p50 | p95 | Max |
| --- | --- | --- | --- | --- |
| Wallets holding 3 or more tokens | 18 | 1.95 s | 2.94 s | 2.94 s |
| All sampled wallets | 25 | 1.70 s | 2.80 s | 2.94 s |

Target: p95 cold /api/w, wallets holding >= 3 tokens at most 4.00 s. Result: met.
Failed lookups: 0.

## Wallet page, 50 cold lookups (ADR 0031)

Distinct recent holders from Transfer logs (project wallets left out), each looked up once on the live site with `x-pegang-measure: 1`.
Target: at least 98% answered with a fresh read and p95 under 4 s. No address is stored. Every run is kept, including runs that missed the target.

| Measured | Site | Base block | Lookups | Fresh reads | p50 | p95 | RPC order | Target |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-07T17:44:00.849Z | https://pegang.sasateguh.com | 67374157 | 50 | 50 | 1.85 s | 4.24 s | base-rpc.publicnode.com, base.drpc.org, 1rpc.io, mainnet.base.org | not met |
| 2026-12-07T17:52:31.814Z | https://pegang.sasateguh.com | 67376803 | 50 | 50 | 1.91 s | 2.46 s | base-rpc.publicnode.com, base.drpc.org, 1rpc.io, mainnet.base.org | met |

## Live counts

One read of `/api/stats` on the live site per row, with `x-pegang-measure: 1`. Base block = the latest block the engine had read.
Notices are agent notices the engine wrote; the onchain column counts those the agent also posted on chain.

| Measured | Site | Base block | Tokens read | Agent notices | Notices onchain |
| --- | --- | --- | --- | --- | --- |
| 2026-12-07T18:26:18.157Z | https://pegang.sasateguh.com | 67387184 | 236 | 170 | 0 |
| 2026-12-08T16:06:15.576Z | https://pegang.sasateguh.com | 67776684 | 236 | 171 | 1 |
| 2026-12-09T13:55:28.330Z | https://pegang.sasateguh.com | 68169749 | 236 | 171 | 1 |
| 2026-12-09T16:13:10.307Z | https://pegang.sasateguh.com | 68211757 | 236 | 171 | 1 |
| 2026-12-10T00:15:48.787Z | https://pegang.sasateguh.com | 68355460 | 236 | 171 | 1 |
| 2026-12-10T01:13:07.160Z | https://pegang.sasateguh.com | 68373506 | 236 | 171 | 1 |
| 2026-12-11T00:15:57.022Z | https://pegang.sasateguh.com | 68787468 | 236 | 173 | 3 |
| 2026-12-11T15:43:25.568Z | https://pegang.sasateguh.com | 69066561 | 236 | 173 | 3 |
| 2026-12-11T15:53:42.758Z | https://pegang.sasateguh.com | 69069561 | 236 | 173 | 3 |
