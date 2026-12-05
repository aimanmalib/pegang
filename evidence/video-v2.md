# Demo video v2: measurements (2026-12-05)

Built from `scripts/video/` (ADR 0028). The MP4s live in the owner file drop, not in the repo, except the 28 s web cut served on the
home page (`apps/web/public/media/pegang-demo-v2-28s-720p.mp4`).

| File | Video | Audio | Integrated | True peak | sha256 (first 12) |
|---|---|---|---|---|---|
| `pegang-demo-v2-final.mp4` (music) | 1920x1080, 92.0 s | 92.0 s | -16.9 LUFS | -2.7 dBFS | e767bee0f705 |
| `pegang-demo-v2-final-tanpa-muzik.mp4` (no music) | 1920x1080, 92.0 s | 92.0 s | -16.5 LUFS | -3.2 dBFS | d60ceca62901 |
| `pegang-demo-v2-short.mp4` (music) | 1920x1080, 27.4 s | 27.4 s | -16.7 LUFS | -3.0 dBFS | 4c2a8c5dff20 |
| `pegang-demo-v2-short-tanpa-muzik.mp4` (no music) | 1920x1080, 27.4 s | 27.4 s | -16.6 LUFS | -3.1 dBFS | 4ad23c01d364 |
| `apps/web/public/media/pegang-demo-v2-28s-720p.mp4` (web cut, no music) | 1280x720, 27.4 s | 27.4 s | (from the row above) | | ede251113f63 |

Measured with `ffprobe` (stream durations) and `ffmpeg -af ebur128=peak=true` by `scripts/video/finish.sh`, which ran on a pool machine
through `berat`. Standard for this entry: at most 140 s, -16 ± 1 LUFS, true peak at most -1 dBFS, audio length equal to video length.

## Numbers on screen and where they came from

Read by `scripts/video/tangkap.py` on 2026-12-05 04:16 UTC (`work/aset/data.json`), all from the live site:

- **Notice 21:** SNDKc, multiplier 1 to 8, Base block 59675037, recorded 19 Nov 2026 21:56 UTC, effective 20 Nov 2026 05:00 UTC, so the
  lead was 7 h 4 min (`/api/notices/21`). Status "recorded off chain": the notice was published on the site, not on chain.
- **NVDAc holders:** 18,819, GeckoTerminal holder count updated 2026-12-05 04:11 UTC (`/api/c/NVDAc`).
- **Tokens monitored:** 236 (`/api/stats` and `/v1/tokens`). The agent polls multipliers every 300 s (`limits.json`
  `multiplier_poll_interval_s`).
- **The 1 Oct NVDAc change:** 1 to 1.000537939 at Base block 52041960 (unchanged since v1).
- **Ask Pegang:** two live questions through the Ask page: "What changed for SNDKc holders on 20 November 2026?" (answered, with sources
  `/t/SNDKc`, `/n/22`, `/n/21`) and "Should I buy NVDAc?" (declined). The answer is shown as returned. One sentence in it ("Each
  share-equivalent unit now represents 8x the prior amount") is the model's loose wording: each token now counts for 8 share-equivalent
  units. The page itself tells readers to check each figure against its source, and the stage highlights the sources, not that sentence.
- The wallet is the public holder address already used by `e2e/web_shots.py`, shown shortened.

## Narration

AI voice clone of the builder (ElevenLabs `eleven_v3`), labelled on the end card and in `kongsi.txt`. Lines unchanged from v1 (reveal,
wallet, sources, API) reuse the v1 takes. Final transcription (ElevenLabs Scribe on the mixed audio of the no-music master):

> November 19, 21:56 UTC. SNDKC, a tokenized stock on Base, scheduled an eight times multiplier change. Pegang posted a notice seven
> hours before it took effect. Most changes pass in silence. 18,819 wallets hold NVDAC. On October 1st, each token became 1.000538
> share equivalents. No notice reached them. Pegang is an agent for people who already hold. It reads the chain and tells you what
> changed. Paste any Base wallet. No connection, no sign-in. Pegang lists every tokenized stock it holds in tokens and in share
> equivalents after the multiplier. Every figure names the block, contract, or feed it came from. Every five minutes, the agent reads
> Base for multiplier changes across 236 tokens. Each change becomes a notice in the feed, and every Monday, it writes a weekly report.
> Ask Pegang answers from the same records and names its sources. Ask it what to buy, and it declines. Other agents get the same data,
> a public API, an open API file, and a skill file they can read. Pegang never trades. No swaps, no custody, no advice. Built for the
> agentic stock finance track at pegang.sastegu.com.

Every line matches `scripts/video/skrip.json`. "SNDKC", "NVDAC" and "pegang.sastegu.com" are the transcriber's spellings of SNDKc, NVDAc
and pegang.sasateguh.com. Two earlier takes of the last line were transcribed as "agentic stop finance"; the kept take reads "stock".
A person still has to listen once: the agent that built the video cannot hear it.

## Scenes

1. 0 to 12.9 s: Notice 21 in the live app, before/after and effective/recorded rows highlighted, lead-time card.
2. 12.9 to 25.7 s: the silent NVDAc change (holders read today).
3. 25.7 to 45.4 s: wallet lookup, tokens and share-equivalent units, the proof line.
4. 45.4 to 57.0 s: the agent cycle over every monitored token, the Feed (the SNDKc notice row), the weekly report.
5. 57.0 to 65.0 s: Ask Pegang answers with sources, then declines "Should I buy NVDAc?".
6. 65.0 to 71.0 s: `skill.md` and the API for other agents.
7. 71.0 to 92.0 s: what Pegang does not do, the URL and track, then `disclaimer.full` from `config/i18n/en.json` held about 11 s.

No Holder Pass, on-chain notice or receipt scene: the contracts are not deployed yet (ADR 0028). No testnet scene.
