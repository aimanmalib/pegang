# Demo video v3: measurements (2026-12-08)

Built from `scripts/video/` (ADR 0043). The MP4s live in the owner file drop, not in the repo. v2 (`evidence/video-v2.md`) is kept as an
archive and is not used anywhere.

| File | Video | Audio | Integrated | True peak | sha256 (first 12) |
|---|---|---|---|---|---|
| `pegang-demo-v3-final.mp4` (music) | 1920x1080, 115.6 s | 115.593 s | -16.9 LUFS | -3.2 dBFS | 50f9feb94170 |
| `pegang-demo-v3-final-tanpa-muzik.mp4` (no music) | 1920x1080, 115.6 s | 115.593 s | -16.6 LUFS | -3.3 dBFS | b335cd9aa976 |
| `pegang-demo-v3-short.mp4` (music) | 1920x1080, 27.4 s | 27.4 s | -16.7 LUFS | -2.8 dBFS | 2e2136d1db91 |
| `pegang-demo-v3-short-tanpa-muzik.mp4` (no music) | 1920x1080, 27.4 s | 27.4 s | -16.5 LUFS | -3.2 dBFS | 39eaaf2eb956 |

Frames were rendered through `berat` on the host route (memory and CPU capped, 569 s); `scripts/video/finish.sh` ran on a pool machine
through `berat --resepi ffmpeg` (121 s) and printed the stream durations and `ebur128` figures above. Standard for this entry: at most
140 s, -16 ± 1 LUFS, true peak at most -1 dBFS, audio length equal to video length (difference 7 ms, one AAC frame).

## Numbers on screen and where they came from

Read by `scripts/video/tangkap.py` on 2026-12-08 07:40 UTC (`work/aset/data.json`), all from the live site with `x-pegang-measure: 1`:

- **Notice 21:** SNDKc, multiplier 1 to 8, Base block 59675037, recorded 19 Nov 2026 21:56 UTC, effective 20 Nov 2026 05:00 UTC
  (lead 7 h 4 min, `/api/notices/21`), unchanged since v2.
- **NVDAc holders:** 18,962, GeckoTerminal holder count updated 2026-12-08 07:16 UTC (`/api/c/NVDAc`).
- **Tokens monitored:** 236 (`/api/stats`, `/v1/tokens`); polled every 300 s (`limits.json multiplier_poll_interval_s`).
- **End card:** 236 tokens monitored, 170 notices since 16 Nov 2026, read 8 Dec 2026 (`/api/stats`).
- **On-chain scene:** input of transaction `0x60e23b3f0d6d673a4c1873e14fb60a709fced23f52f74ef910a43bb1d1ee0d39` (setAttester, Base
  Sepolia block 68822080), read from `https://sepolia.base.org`; `tangkap.py` asserts it ends with `config/sepolia.json builderSuffix`
  (builder code `bc_odn9ipy6`). Notice contract `0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7`. On-chain notices start at id 171; none
  existed at capture time, so the scene shows how notices are written, with no count.
- **Holder Pass scene:** screens of `e2e/pass_relay.py` (SP4a run, 8 Dec 2026 00:18 UTC) against the mirror contracts on a local anvil
  chain, labelled "Test run on a local chain (anvil)" on screen, URL bar `localhost`, said in the narration. No pass was made on Base
  Sepolia or any public network for the video. `/v1/stats` at capture: 0 passes, 0 distinct users on Base Sepolia.
- **MCP:** `POST /mcp` with the four tool names from `content/api/mcp.json`.
- **Ask Pegang:** the same two questions as v2, captured again live ("What changed for SNDKc holders on 20 November 2026?" answered with
  sources; "Should I buy NVDAc?" declined).

## Narration

ElevenLabs `eleven_v3` (voice in `garis.json`). New takes: `hook2`, `rantai`, `pas` (the first take was heard as "base minute"; the
kept take spells "main net" for the voice), `api3`. Final transcription (ElevenLabs Scribe on the mixed audio):

> November 19, 21:56 UTC. `SNDKC`, a tokenized stock on Base, scheduled an eight times multiplier change. Pegang posted a notice seven
> hours before it took effect. Most changes pass in silence. 18,962 wallets hold `NVDAC`. On October 1st, each token became 1.000538
> share equivalents. No notice reached them. Pegang is an agent for people who already hold. It reads the chain and tells you what
> changed. Paste any Base wallet. No connection, no sign-in. Pegang lists every tokenized stock it holds in tokens and in share
> equivalents after the multiplier. Every figure names the block, contract, or feed it came from. Every five minutes, the agent reads
> Base for multiplier changes across 236 tokens. Each change becomes a notice in the feed, and every Monday, it writes a weekly report.
> The agent also writes each new notice to its own contract on Base Sepolia, a test network. One transaction per notice, tagged with
> its builder code. A holder can take a free holder pass that cannot be transferred. Pegang checks the balance on Base mainnet, and the
> holder signs one message with no fee, shown here in a test run on a local chain. Ask Pegang answers from the same records and names
> its sources. Ask it what to buy, and it declines. Other agents get the same data, a public API, an MCP server with four read-only
> tools, and a skill file. Pegang never trades. No swaps, no custody, no advice. Built for the Agentic Stock Finance Track at
> pegang.sasategu.com.

Every line matches `scripts/video/skrip.json`; `SNDKC`, `NVDAC` and "pegang.sasategu.com" are the transcriber's spellings. The end card
has no narration label.

## Scenes

1. 0 to 12.9 s: notice 21 in the live app, lead-time card.
2. 12.9 to 27.6 s: the silent NVDAc change (holders read today).
3. 27.6 to 47.3 s: wallet lookup, share-equivalent units, the proof line.
4. 47.3 to 58.9 s: the agent cycle over every monitored token, the Feed, the weekly report.
5. 58.9 to 67.5 s: one transaction per notice on Base Sepolia, builder-code suffix lit in a real transaction input.
6. 67.5 to 79.5 s: Holder Pass sign-in and recorded pass, test run on a local chain (labelled).
7. 79.5 to 87.5 s: Ask Pegang answers with sources, then declines "Should I buy NVDAc?".
8. 87.5 to 94.6 s: API, MCP server (four read-only tools) and `skill.md`.
9. 94.6 to 115.6 s: what Pegang does not do, URL and track, `disclaimer.full`, one line of numbers read on the capture day.
