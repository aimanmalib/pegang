# Post 12: check-your-wallet (Day 27)

The daily generator (`node scripts/bip/daily.mjs --date <day>`) fills every `{placeholder}` from a measurement taken that day
(see `measures` in `config/bip.json`). A placeholder that cannot be measured holds the post; an older number is never used.
The wallet lookup is the address box on the home page, which opens `/w/<address>` (route `w` in `apps/web/src/App.tsx`).

## Post

```text
Day {day}. Hold a tokenized stock on Base? Paste your own address at pegang.sasateguh.com. Pegang reads {tokens} tokens and shows each holding as share-equivalents, with the multiplier and the block it was read at. No sign-in. @buildonbase #StocksMaxxing
```

## Media

One real capture of the live home page with the address box.
