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
