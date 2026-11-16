# Demo video v1: measurements (2026-11-16)

Files (owner file drop, not in the repo: the MP4s are 2.4 to 9.1 MB each and are regenerated from `scripts/video/`):

| File | Video | Audio | Integrated | True peak | sha256 (first 12) |
|---|---|---|---|---|---|
| `pegang-demo-v1-final-muzik.mp4` | 1920x1080, 73.0 s | 73.0 s | -16.7 LUFS | -2.9 dBFS | 81d20f0b1d7b |
| `pegang-demo-v1-final-tanpa-muzik.mp4` (no music) | 1920x1080, 73.0 s | 73.0 s | -16.5 LUFS | -3.4 dBFS | 950b2437cba2 |
| `pegang-demo-v1-short-muzik.mp4` | 1920x1080, 28.4 s | 28.4 s | -16.9 LUFS | -3.2 dBFS | 37638e509252 |
| `pegang-demo-v1-short-tanpa-muzik.mp4` (no music) | 1920x1080, 28.4 s | 28.4 s | -16.5 LUFS | -3.3 dBFS | 8273a3c60116 |

Measured with `ffprobe` (stream durations) and `ffmpeg -af ebur128=peak=true` by `scripts/video/finish.sh`. Standard: 70 to 90 s,
-16 to -17 LUFS, true peak at most -1.5 dBTP, audio length equal to video length.

- **Music bed:** music alone -25.2 LUFS against narration with effects -14.3 LUFS before normalisation, so the music sits 10.9 dB
  under the voice. Music: Sascha Ende, ende.app (CC BY 4.0), credited in the caption of the music version.
- **Final transcription** (ElevenLabs Scribe on the mixed video audio): "17,204 wallets hold nVDAC on Base. On October 1st, each
  token became 1.000538 share equivalents. No notice reached their wallets. Pegang is an agent for people who already hold. It reads
  the chain and tells you what changed. Paste any Base wallet. No connection, no sign-in. Pegang lists every tokenized stock it holds
  in tokens and in share equivalents after the multiplier. Every figure names the block, contract, or feed it came from. Each token
  page shows its multiplier history and the pool price next to the reference price with the gap between them. Behind it, an agent
  checks all 72 tokens on a fixed cycle and writes a notice when something changes. Other agents get the same data, a public API, an
  OpenAPI file, and a skill file they can read. Pegang never trades. No swaps, no custody, no advice. In English and Malay at
  pegang.sasateguh.com." Every line matches `scripts/video/skrip.json`; "nVDAC" is the transcriber's spelling of NVDAc.
- **Narration:** AI voice clone of the builder (ElevenLabs, `eleven_v3`), labelled on the end card. A person still has to listen once:
  the agent that built the video cannot hear it.
- **Scenes only show what is live:** the problem from live data, wallet lookup, source line, token page, the agent's token cycle with
  the one multiplier change on record, `skill.md`, and the end card. No Holder Pass, receipt or on-chain notice scene: those wait for
  the contract (PRD 8.4).
- **On-screen numbers and their sources (read 16 Nov 2026):** 17,204 NVDAc holders (GeckoTerminal via `/api/c/NVDAc`, labelled with
  the read date); multiplier 1 to 1.000537939 on 1 Oct 2026 (Base block 52041960, `/api/t/NVDAc`); 72 tokens (`/v1/tokens`). The
  wallet is the public holder address already used by `e2e/web_shots.py`, shown shortened.
- **Short cut (28.4 s):** hook (0 to 13.8 s) + wallet lookup (20.4 to 31.0 s) + the last 4 s of the end card.
