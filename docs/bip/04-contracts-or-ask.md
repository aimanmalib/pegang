# Post 4: contracts-or-ask (Day 20)

The daily generator (`node scripts/bip/daily.mjs --date <day>`) fills every `{placeholder}` from a measurement taken that day
(see `measures` in `config/bip.json`). A placeholder that cannot be measured holds the post; an older number is never used.

## Post (onchain)

Used only when the Holder Pass contract is live (`mint_ui` on).

```text
Day {day}. Pegang's two contracts are on Base mainnet. The Holder Pass is free and cannot be transferred. The contract checks your token balance itself and never holds anything. Addresses and source: pegang.sasateguh.com/stats @buildonbase #StocksMaxxing
```

## Post (offchain)

```text
Day {day}. Ask Pegang answers plain questions about multipliers and distributions from the same recorded data Pegang shows on its pages. It declines to say what to do with your tokens. pegang.sasateguh.com/ask @buildonbase #StocksMaxxing
```

## Media

One real capture of the live page: `/` when the contracts are live, otherwise `/ask`.

