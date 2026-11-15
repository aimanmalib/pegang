# Post 3: read-only site live

Status: held. Nothing is posted before the owner releases the project, and this post only goes out once the site is public
at its own address (the link is added then). The owner posts from their own account; the builder never posts.

Re-run `node scripts/measure/wallet-lookup.mjs` against the live site on the morning of the post and update the token count
here and in the facts block if it changed.

## Post

```text
Day 5. Pegang's read-only pages are up. Paste a Base wallet and see share-equivalent units, the units that came from dividends, and the pool price beside the reference, each with the block it was read at. 72 tokenized stocks tracked. @buildonbase #StocksMaxxing
```

## Media

A 1600x900 PNG of the real wallet page (desktop) from the live site, taken on the day.

## Facts

Every number in the post comes from a recorded measurement. `format` says how the stored value is written in the post.

```json
[
  { "text": "72", "source": "evidence/measured/wallet-lookup.json", "path": "tokensRead", "format": "int" }
]
```
