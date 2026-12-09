# 0055 Pool prices: one GeckoTerminal call per cycle, rotation, on-chain fallback

Date: 2026-12-09

## Context
Measured 9 Dec 2026 12:27 UTC: 75 of 236 monitored tokens had a pool price and every one was marked stale (42 under
1 h, 27 over 24 h, oldest 218 h). Each cycle sent up to 6 GeckoTerminal `tokens/multi` calls over all 236 tokens in
address order; the last call of the burst got HTTP 429, which paused the host for `price_stop_after_refusal_s` (3600 s).
So prices refreshed once an hour at best, always for the same first ~150 addresses, and the tokens with the highest
addresses never got a price at all.

## Decision
- `limits.json engine.price_rotate_per_cycle` (1) replaces `price_max_calls_per_cycle` (6): GeckoTerminal calls per
  5-minute cycle, each for up to `price_max_addresses_per_call` (30) tokens.
- Rotation (`apps/api/src/engine/prices-rotation.ts`): tokens with a pool (a recorded top pool or any pool tick) are
  asked oldest attempt first, then largest reserve. With 75 pooled tokens every one is asked at least every 3 cycles
  (15 min). Tokens with no pool yet get the call once per `price_discovery_interval_s` (3600 s), and every cycle while
  no token has a pool, so a new pool is still found.
- Calls send `include=top_pools`; the top pool address, GeckoTerminal dex id and the quote token are stored in
  `price_rotation`.
- On 403/429, and on every cycle while the host is paused, the `price_onchain_top_n` (10) pooled tokens with the
  largest reserve are priced straight from their pool in one Multicall3 call on the archive RPC readers (ADR 0031):
  `slot0()` sqrtPriceX96 for concentrated-liquidity pools, `getReserves()` for constant-product pools.
  `config/mainnet.json pricePools` maps GeckoTerminal dex ids to that math and lists the quote tokens counted at 1 USD
  (USDC). Only `aero-slipstream-base` is listed: it is the top pool dex of the largest tokens (fixture below), and the
  project gate keeps trading-venue names out of `apps/`, `config/` and `content/`, so other dex ids are not added.
  Aerodrome basic pools are left out because their stable pools do not price by reserve ratio; a pool on an unlisted
  dex or quoted in anything else is skipped and keeps its last GeckoTerminal price. No API key, no new host.
- Each tick records its source (`gecko` or `onchain`) in a side table `pool_tick_source`; `pool_ticks` keeps its
  five-column layout so the previous image still runs after `deploy.sh --rollback`. `priceView` returns `source` with
  the tick time.

## Evidence
- Recorded fixture `evidence/fixtures/gecko-top-pools.json` (9 Dec 22:15 UTC): the NVDAc, GOOGLc and SNDKc top pools
  are Aerodrome Slipstream pools quoted in USDC; the recorded NVDAc `slot0` prices NVDAc at 134.6 against 131.8 from
  GeckoTerminal the same minute.
- One run on a copy of the live engine database: cycle 1 discovery = 1 call, cycle 2 rotation = 1 call (30 ticks),
  paused cycle = 0 calls and 9 of 10 top pools read on chain (NVDAc 134.72, reference 134.70).

## Rollback
`deploy.sh --rollback`. The new tables are ignored by the previous image. Setting `price_rotate_per_cycle` back to 6
and `price_onchain_top_n` to 0 restores the old call pattern without a code change.
