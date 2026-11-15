# Post 2: multiplier facts

Status: held. Nothing is posted before the owner releases the project. The owner posts from their own account; the builder never posts.

The two multiplier values are fixed history (recorded blocks), so they do not need re-measuring on the day. Check that the
post still reads true on the morning it goes out: the multiplier may have moved again since.

## Post

```text
Day 3. One token is not always one share. On @base each tokenized stock has a multiplier: NVDAc moved to 1.000538 on Oct 1, SANc to 1.010571 on Nov 5. The balance stays the same; the share-equivalent grows. Pegang reads it for every token. @buildonbase #StocksMaxxing
```

## Media

None yet. A 1600x900 PNG of the real token page (`/t/NVDAc`) once the site is public.

## Facts

Every number in the post comes from a recorded measurement. `format` says how the stored value is written in the post.

```json
[
  { "text": "1.000538", "source": "evidence/vectors.json", "path": "vectors.0.changes.0.after", "format": "wad6" },
  { "text": "Oct 1", "source": "evidence/vectors.json", "path": "vectors.0.changes.0.timestamp", "format": "monthDayUtc" },
  { "text": "1.010571", "source": "evidence/vectors.json", "path": "vectors.2.changes.0.after", "format": "wad6" },
  { "text": "Nov 5", "source": "evidence/vectors.json", "path": "vectors.2.changes.0.timestamp", "format": "monthDayUtc" }
]
```

NVDAc block 52,041,960 and SANc block 53,559,803 (Base mainnet), both recorded with their logs in `evidence/vectors.json`.
