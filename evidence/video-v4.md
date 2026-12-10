# Demo video v4: measurements (2026-12-10)

Built from `scripts/video/` (ADR 0062, on top of ADR 0043). The MP4s are in the owner file drop, not in the repo. v3 (`evidence/video-v3.md`)
is kept as an archive.

| File | Video | Audio | Integrated | True peak | sha256 (first 12) |
|---|---|---|---|---|---|
| `pegang-demo-v4-final.mp4` (music) | 1920x1080, 115.6 s | 115.593 s | -16.8 LUFS | -3.1 dBFS | 00c2bc33e6e1 |
| `pegang-demo-v4-final-tanpa-muzik.mp4` (no music) | 1920x1080, 115.6 s | 115.593 s | -16.5 LUFS | -3.3 dBFS | dcdc0e58091c |
| `pegang-demo-v4-short.mp4` (music) | 1920x1080, 27.4 s | 27.4 s | -16.7 LUFS | -3.0 dBFS | f3c60627ff99 |
| `pegang-demo-v4-short-tanpa-muzik.mp4` (no music) | 1920x1080, 27.4 s | 27.4 s | -16.5 LUFS | -3.1 dBFS | 1f094ae23ba8 |

Frames were rendered through `berat` on the capped host route (2 CPU, 3 GB, 564 s), because frames need a browser.
`scripts/video/finish.sh` ran on a pool machine through `berat --resepi ffmpeg` (114 s) and printed the stream durations and `ebur128`
figures above. Standard for this entry: at most 120 s, -16 to -17 LUFS, audio length equal to video length (difference 7 ms, one AAC frame).
Frames read back at 60 s and 70 s: the on-chain notice panel and the live `/pass` page. Neither shows a local chain or `setAttester`.

## Numbers on screen and where they came from

Read by `scripts/video/tangkap.py` on 2026-12-10 05:33 UTC (`work/aset/data.json`), all from the live site with `x-pegang-measure: 1`:

- **Notice 21:** SNDKc, multiplier 1 to 8, Base block 59675037, unchanged since v2.
- **NVDAc holders:** 19,091, GeckoTerminal holder count updated 2026-12-10 05:33 UTC (`/api/c/NVDAc`).
- **Tokens monitored:** 236 (`/api/stats`, `/v1/tokens`).
- **End card:** 236 tokens monitored, 171 notices since 16 Nov 2026, read 10 Dec 2026 (`/api/stats`).
- **On-chain scene:** input of transaction `0x157c51463a0f17c2acb39d87928878661e3e5a65114443165e68317e98b1ffde`, notice 171 (JNJc),
  Base Sepolia block 69093749, sent by the agent's relayer to the notice contract `0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7`, read
  from `https://sepolia.base.org`. `tangkap.py` asserts that it is sent to the notice contract and that the input ends with
  `config/sepolia.json builderSuffix` (builder code `bc_odn9ipy6`). On screen: `base-sepolia.blockscout.com/tx/0x157c…ffde`. This is
  agent work, one transaction for one real notice. It is not counted as usage.
- **Holder Pass scene:** the live `/pass` page captured with no wallet connected: "Base Sepolia (testnet), balance checked on Base
  mainnet", then the connect step (Base Account or an existing wallet). Labelled on screen "no wallet connected, no pass made for this
  video". No pass was made on any network for the video. `/v1/stats` at capture: 0 passes, 0 distinct users on Base Sepolia.
- **MCP and Ask Pegang:** as in v3, captured again live.

## Narration

ElevenLabs `eleven_v3`, same voice as v3 (`garis.json`). New takes: `hook2` (holder count) and `pas` (live page, no local chain). All
other lines are the v3 takes. Final transcription (ElevenLabs Scribe on the mixed audio):

> November 19, 21:56 UTC. `SNDKC`, a tokenized stock on Base, scheduled an eight times multiplier change. Pegang posted a notice seven
> hours before it took effect. Most changes pass in silence. 19,091 wallets hold `NVDAC`. On October 1st, each token became 1.000538
> share equivalents. No notice reached them. Pegang is an agent for people who already hold. It reads the chain and tells you what
> changed. Paste any Base wallet. No connection, no sign-in. Pegang lists every tokenized stock it holds in tokens and in share
> equivalents after the multiplier. Every figure names the block, contract, or feed it came from. Every five minutes, the agent reads
> Base for multiplier changes across 236 tokens. Each change becomes a notice in the feed, and every Monday, it writes a weekly report.
> The agent also writes each new notice to its own contract on Base Sepolia, a test network. One transaction per notice, tagged with
> its builder code. A holder can take a free holder pass that cannot be transferred. Pegang checks the balance on Base mainnet and
> records the pass on Base Sepolia. Continue with a Base account passkey, and the holder signs one message with no fee. Ask Pegang
> answers from the same records and names its sources. Ask it what to buy, and it declines. Other agents get the same data, a public
> API, an MCP server with four read-only tools, and a skill file. Pegang never trades. No swaps, no custody, no advice. Built for the
> Agentic Stock Finance Track at pegang.sasategu.com.

Every line matches `scripts/video/skrip.json`. `SNDKC`, `NVDAC` and "pegang.sasategu.com" are the transcriber's spellings. The end
card has no narration label.

## Scenes

1. 0 to 12.9 s: notice 21 in the live app, lead-time card.
2. 12.9 to 26.3 s: the silent NVDAc change (holders read on the recording day).
3. 26.3 to 46.0 s: wallet lookup, share-equivalent units, the proof line.
4. 46.0 to 57.6 s: the agent cycle over every monitored token, the Feed, the weekly report.
5. 57.6 to 66.2 s: one transaction per notice on Base Sepolia: the input of the first notice transaction (JNJc), builder-code suffix lit.
6. 66.2 to 79.5 s: the live Holder Pass page on Base Sepolia, network line, then the connect step.
7. 79.5 to 87.5 s: Ask Pegang answers with sources, then declines "Should I buy NVDAc?".
8. 87.5 to 94.6 s: API, MCP server (four read-only tools) and `skill.md`.
9. 94.6 to 115.6 s: what Pegang does not do, URL and track, `disclaimer.full`, one line of numbers read on the capture day.

Short cut (`garis.json video.short`): 0 to 12.9 s, 32.2 to 42.2 s, 101.1 to 105.6 s.
