# Post 1: start

Status: held. Nothing is posted before the owner releases the project. The owner posts from their own account; the builder never posts.

Re-measure the holder count on the morning of the post (`node scripts/bip/holders.mjs NVDAc`), then update the number in the post
and in the facts block below. `tests/bip/posts.test.ts` fails if the two disagree with `evidence/bip/holders.json`.

## Post

```text
Day 1. 17,132 wallets hold NVDAc on @base. On Oct 1 each token quietly became 1.000538 share-equivalents. No notice reached their wallets. I'm building Pegang: an agent for people who already hold. @buildonbase #StocksMaxxing
```

## Media

None yet. The first PNG (1600x900) comes from the real wallet view once it exists; until then the post goes out as text only.

## Facts

Every number in the post comes from a recorded measurement. `format` says how the stored value is written in the post.

```json
[
  { "text": "17,132", "source": "evidence/bip/holders.json", "path": "tokens.NVDAc.holders", "format": "int" },
  { "text": "Oct 1", "source": "evidence/vectors.json", "path": "vectors.0.changes.0.timestamp", "format": "monthDayUtc" },
  { "text": "1.000538", "source": "evidence/vectors.json", "path": "vectors.0.changes.0.after", "format": "wad6" }
]
```

The multiplier change is NVDAc block 52,041,960 (Base mainnet), recorded with its `CorporateAction` log in `evidence/vectors.json`.
