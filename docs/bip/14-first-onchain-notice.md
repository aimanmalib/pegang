# Post 14: first-onchain-notice (when notices go on chain)

The daily generator (`node scripts/bip/daily.mjs --date <day>`) fills every `{placeholder}` from a measurement taken that day
(see `measures` in `config/bip.json`). A placeholder that cannot be measured holds the post; an older number is never used.

## Post

```text
Day {day}. A Pegang notice is now on Base. The agent recorded the hash of notice {first_onchain_notice} in the PegangAgent contract, with its Builder Code on the transaction. Anyone can check the document against the hash. {first_onchain_tx} @buildonbase #StocksMaxxing
```

## Media

One real capture of the live notice page.

