# Measured

Generated from `evidence/measured/*.json` by `scripts/measure/`. Do not edit by hand.

## Wallet lookup, cold

Measured 2026-11-15T21:42:21.603Z at Base block 57942815 by `scripts/measure/wallet-lookup.mjs` against the pegang-api container on the host network (no CDN, no public route).
Engine had read 72 tokens. Sample: recorded holders in evidence/fixtures/positions.json. Each wallet was looked up once (cold unless noted).

| Sample | Lookups | p50 | p95 | Max |
| --- | --- | --- | --- | --- |
| Wallets holding 3 or more tokens | 0 | n/a | n/a | n/a |
| All sampled wallets | 6 | 0.94 s | 1.12 s | 1.12 s |

Target: p95 cold /api/w, wallets holding >= 3 tokens at most 4.00 s. Result: no sampled wallet held 3 or more tokens.
Failed lookups: 0.

Wallets holding 3 or more tokens are found through a recent Transfer log query. When this run was made every public host in config/mainnet.json refused that query (HTTP 403 or 429), so the sample is the recorded holders and the 3-token figure is still open.
