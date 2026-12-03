# Post 9: how-it-is-built (Day 25)

The daily generator (`node scripts/bip/daily.mjs --date <day>`) fills every `{placeholder}` from a measurement taken that day
(see `measures` in `config/bip.json`). A placeholder that cannot be measured holds the post; an older number is never used.

## Post

```text
Day {day}. How Pegang gets built. AI coding agents on my own server write the code and tests from a written spec. Separate AI sessions review it. I run the service and I answer for it. Every chain figure is read from Base, not generated. @buildonbase #StocksMaxxing
```

## Media

One real capture of the live NVDAc token page (the multiplier history with its blocks).

