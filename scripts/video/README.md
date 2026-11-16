# Demo video source

The demo video is a composed film built from real captures of the live app, not a raw screen recording. Every frame is a pure
function of time (`work/stage.html`, `window.seek(t)`), so a render gives the same frames on any host load. Built with the host kit
`vp` (video-pembelajaran); see `docs/decisions/0020-demo-video.md`.

| File | What |
|---|---|
| `skrip.json` | narration lines: `sari` = burned subtitle, `baca` = text sent to the voice when the spoken form differs, `peta` = subtitle word to spoken phrase |
| `garis.json` | scene times, voice start per line, events tied to spoken words, sound effects, length |
| `tangkap.py` | captures the live site (GET only) into `work/aset/`: four pages, element boxes, token symbols and `skill.md` |
| `work/stage.html` | the stage: eight scenes, camera moves and highlights over the captures, subtitles |
| `finish.sh` | loudness to -16.5 LUFS, true peak under -1.5 dBTP, and the short cut (hook + wallet lookup + end card) |
| `kongsi.txt` | post caption, music credit and the AI voice label |

## Rebuild

```bash
ujian-pelayar.sh python3 scripts/video/tangkap.py            # live captures
cp <Source Serif 4 and IBM Plex Mono 400/500 woff2> scripts/video/work/   # OFL fonts, not tracked
vp suara scripts/video        # narration (cached by text hash; regenerating changes the take)
VP_FILEDROP=<file-drop-dir> vp semua scripts/video   # data, frames, sound, MP4s
bash scripts/video/finish.sh <file-drop-dir> <file-drop-dir>
```

Numbers on screen come from the live API at capture time (holders from GeckoTerminal with the read date, the multiplier change with
its block). When they change, capture again, edit the hook line and regenerate only that line.
