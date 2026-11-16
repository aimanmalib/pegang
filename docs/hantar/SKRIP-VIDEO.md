# Demo video script: Stocks Maxxing Season

> Shared template (D36). Length limit = `video[].had_saat` in the entry's `hantar.json`. real recording of the app only unless
> `POLISI-AI.md` allows otherwise. English subtitles (burned in, or an `.srt` next to the MP4).

- **Target length:** 70 to 90 s (PRD video spec).
- **Cold open (0 to 10 s):** the strongest product moment first, under one problem sentence. Product on screen from the first frame.
- **Narration:** (a) subtitles only, safest default; (b) the participant's own voice (`NARATOR.md`); (c) a synthetic voice only when
  `POLISI-AI.md` allows it and it is disclosed.
- **Audio:** loudness normalised; no silence or black frames in the first 15 s.

## Scenes (v1, 73 s; source `scripts/video/`, measurements `evidence/video-v1.md`)

| # | Time | On screen | Narration (burned in as subtitles) |
|---|---|---|---|
| 1 | 0 to 13.8 s | Problem from live data: holder count with read date, multiplier 1 to 1.000538 with its block | 17,204 wallets hold NVDAc on Base. On October 1, each token became 1.000538 share-equivalents. No notice reached their wallets. |
| 2 | 13.8 to 20.4 s | Live home page in a browser | Pegang is an agent for people who already hold. It reads the chain, and tells you what changed. |
| 3 | 20.4 to 31.0 s | A public holder wallet (shortened) typed in, wallet page, position card | Paste any Base wallet. No connection, no sign-in. Pegang lists every tokenized stock it holds, in tokens and in share-equivalents after the multiplier. |
| 4 | 31.0 to 35.4 s | Proof line: block and token contract | Every figure names the block, contract or feed it came from. |
| 5 | 35.4 to 44.8 s | NVDAc token page: multiplier history, then pool, reference and gap | Each token page shows its multiplier history, and the pool price next to the reference price, with the gap between them. |
| 6 | 44.8 to 52.1 s | All monitored tokens ticked in turn; the one change on record | Behind it, an agent checks all 72 tokens on a fixed cycle and writes a notice when something changes. |
| 7 | 52.1 to 58.8 s | `skill.md` from the live site | Other agents get the same data: a public API, an OpenAPI file, and a skill file they can read. |
| 8 | 58.8 to 73.0 s | End card: never trades, URL, AI voice label, independence line | Pegang never trades. No swaps, no custody, no advice. In English and Malay, at pegang.sasateguh.com |

Not in v1 because not live yet: Holder Pass, dividend receipts, on-chain notices, share card (v2 after the contract goes live).

## How to reproduce

See `scripts/video/README.md`: capture, narration, render, `finish.sh`.
