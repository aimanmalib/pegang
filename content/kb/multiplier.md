---
title: The multiplier and distributions
source: https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks
keywords: multiplier, dividend, distribution, split, ratio, newuimultiplier, effectiveat, ui balance, cash dividend, corporate action
---
Each B20 token has a multiplier. Cash dividends on the underlying equity are converted to shares and reflected through a multiplier update, so the token balance in your wallet stays the same while each token represents a little more of the underlying share.

An update is announced with a new multiplier and the time it takes effect (newUIMultiplier and effectiveAt). Pegang reads multiplier(), newUIMultiplier() and effectiveAt() with the block number of every read.

Pegang labels a change a "distribution" when the multiplier rises by a small amount (dividend-like) and a "ratio change" when it moves by more than the configured limit (for example a split). Ratio changes are excluded from dividend receipts.
