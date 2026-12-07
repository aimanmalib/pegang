# Post 9: how-it-watches (Day 25)

The daily generator (`node scripts/bip/daily.mjs --date <day>`) fills every `{placeholder}` from a measurement taken that day
(see `measures` in `config/bip.json`). A placeholder that cannot be measured holds the post; an older number is never used.

## Post

```text
Day {day}. How Pegang watches. Every 5 minutes the agent reads the multiplier of each of the {tokens} tokenized stocks it follows on Base and compares it with the last reading. A change becomes a notice that names the block it was read at. @buildonbase #StocksMaxxing
```

## Media

One real capture of the live NVDAc token page (the multiplier history with its blocks).
