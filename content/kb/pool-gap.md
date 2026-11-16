---
title: Pool price, reference price and the gap
source: https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks
keywords: price, pool, geckoterminal, reference, nav, nav_price, gap, chainlink, feed, market hours, weekend, frozen, liquidity
---
Pegang shows two prices side by side when both exist: the pool price from GeckoTerminal (on-chain pools trade 24/7) and the reference price (nav_price) from the Coinbase Tokenized Stocks API. The gap is the pool price minus the reference, as a percentage.

Reference feeds follow market hours; outside them the reference stays frozen while pools keep trading, so the gap can widen over a weekend. Pegang reports the gap as a measured fact with its time; it is not a signal and Pegang does not say what to do about it.

Only some tokens have a reference price. Without one, Pegang shows the pool price alone and says so.
