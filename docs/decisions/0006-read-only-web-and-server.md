# 0006: Read-only web app and server

Status: accepted (P1c)

## Context

PRD 4.5, 4.8, 4.10 and 4.11 fix the pages, the languages and the look. They leave open how the pages are served, how the
client IP and country are trusted behind traefik, and how the pages are checked in a browser without live chain access.

## Decisions

1. **One Fastify process serves JSON under `/api` and the built Vite app.** Page routes fall back to `index.html` with
   `Cache-Control: no-cache, no-transform`; hashed assets are `immutable`. Wallet pages and `/api/w/*` send
   `X-Robots-Tag: noindex`; `/api/w/*` is `no-store`. Unknown `/api/*` and `/assets/*` are real 404s.
2. **Client IP and country:** `cf-connecting-ip` / `cf-ipcountry` are used only when the socket peer is a local proxy
   (`limits.json` `trust.proxy_cidrs`) and the hop that proxy saw (last `X-Forwarded-For` entry) is in a Cloudflare range
   (`trust.cloudflare_cidrs`). Otherwise the peer is the client and the country is unknown. The US notice strip
   (`us_block_mint`) uses `trust.blocked_mint_countries`.
3. **No router library.** Seven routes and `pushState`; a 40-line `router.tsx` keeps the bundle small for wallet browsers.
4. **Fonts are self-hosted** from `@fontsource` (Source Serif 4, IBM Plex Sans, IBM Plex Mono), latin subsets only.
5. **Every figure is a native `<details>` "Source" note** (block, contract, feed, read time), so it works without script and
   with a screen reader.
6. **Browser checks run against an offline preview server** (`apps/api/src/web/preview.ts`) seeded from recorded fixtures
   (Coinbase token list, recorded multiplier changes and holder balances, one GeckoTerminal response). `e2e/web_shots.py`
   checks Chromium 1440, WebKit iPhone 13 and WebKit 320 px in EN and BM for console errors, horizontal overflow (also with
   every source note open after scrolling) and WCAG AA contrast.
7. **Feed is off-chain for now:** the latest recorded multiplier changes. Onchain notices replace it when the agent exists.
   Pass and notice counts show "Not live yet" until the contract and agent are deployed.

## Rollback

The server is additive: `buildServer` is not yet started by any process (deploy wiring is P1d). Reverting this slice removes
the pages and leaves the engine untouched.
