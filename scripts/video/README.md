# Demo video source

The demo video is a composed film built from real captures of the live app, not a raw screen recording. Every frame is a pure
function of time (`work/stage.html`, `window.seek(t)`), so a render gives the same frames on any host load. Built with the host kit
`vp` (video-pembelajaran); see `docs/decisions/0020-demo-video.md`, for v2 `docs/decisions/0028-demo-video-v2.md`, for v3 `docs/decisions/0043-demo-video-v3.md`, and for v4 `docs/decisions/0062-demo-video-v4.md`.

| File | What |
|---|---|
| `skrip.json` | narration lines: `sari` = burned subtitle, `baca` = text sent to the voice when the spoken form differs, `peta` = subtitle word to spoken phrase |
| `garis.json` | scene times, voice start per line, events tied to spoken words, sound effects, length |
| `tangkap.py` | captures the live site into `work/aset/`: notice, home, wallet, Feed, weekly report, stats, API page and two Ask Pegang answers (GET only plus the listed `POST /v1/ask`, every request marked `x-pegang-measure`), element boxes, token symbols, `skill.md`, live numbers (`data.json`, `live.js`), the input of the first on-chain notice transaction on Base Sepolia with its builder-code suffix, the MCP tool names, the live `/pass` page with no wallet connected, and the disclaimer from `config/i18n/en.json` |
| `work/stage.html` | the stage: eleven scenes, camera moves and highlights over the captures, subtitles |
| `finish.sh` | loudness to -16.5 LUFS, true peak under -1.5 dBTP, and the short cut (`garis.json` `video.short`) |
| `kongsi.txt` | post caption and music credit |

## Rebuild

```bash
ujian-pelayar.sh python3 scripts/video/tangkap.py   # live captures, no wallet connected, no pass made
cp <Source Serif 4 and IBM Plex Mono 400/500 woff2> scripts/video/work/   # OFL fonts, not tracked
vp suara scripts/video        # narration (cached by text hash; regenerating changes the take)
vp data scripts/video && berat --hanya hos --cpu 2 --mem-gb 3 -- 'cd <repo> && vp render scripts/video l --selari 2 && vp bunyi scripts/video && vp gabung scripts/video'
bash scripts/video/finish.sh <file-drop-dir> <file-drop-dir>   # or on a pool machine: PRE=… NAME=… CUT=… via berat --resepi ffmpeg
```

Numbers on screen come from the live API at capture time (`work/aset/live.js`: holders from GeckoTerminal with the read date, tokens
monitored, notice 21). When they change, capture again, edit the `hook2` and `agent2` lines and regenerate only those lines.
Measurements of the current render: `evidence/video-v4.md` (v3: `evidence/video-v3.md`, v2: `evidence/video-v2.md`).
