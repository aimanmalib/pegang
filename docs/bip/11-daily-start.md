# Post 11: daily-start

Status: ready for the owner on 2026-12-03 (MYT). The event now closes on 2026-12-12 23:59 UTC, so from this day the owner posts once a day.
The owner posts from their own account; the builder never posts.

Measured on 2026-12-03 around 01:00 UTC: holders with `node scripts/bip/holders.mjs NVDAc --out evidence/bip/holders-2026-12-03.json`,
the multiplier from the live `/api/t/NVDAc` (saved to `evidence/bip/nvdac-token-2026-12-03.json` with its read block). Re-measure
before posting on a later day: a number from another day is not used.

## Post

```text
Day 19. 18,705 wallets hold NVDAc on @base. On Oct 1 each token became 1.000538 share-equivalents. No notice reached them. I am building Pegang, an agent for people who already hold. From today I post daily. @buildonbase #StocksMaxxing
```

## Media

One real capture of the live NVDAc token page on an iPhone 13 (WebKit, 390 px): the multiplier history with the Oct 1 change and its
block. File in the owner's drop: `pegang-pos-20261203.png`.

## Facts

Every number in the post comes from a recorded measurement. `format` says how the stored value is written in the post.

```json
[
  { "text": "18,705", "source": "evidence/bip/holders-2026-12-03.json", "path": "tokens.NVDAc.holders", "format": "int" },
  { "text": "Oct 1", "source": "evidence/vectors.json", "path": "vectors.0.changes.0.timestamp", "format": "monthDayUtc" },
  { "text": "1.000538", "source": "evidence/bip/nvdac-token-2026-12-03.json", "path": "multiplier", "format": "wad6" }
]
```

The multiplier change is NVDAc block 52,041,960 (Base mainnet). The live read on 2026-12-03 was at block 65,345,878.
