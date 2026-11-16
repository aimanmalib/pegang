# 0020: Demo video as a composed film rendered frame by frame

Status: accepted (2026-11-16, P4e)

## Context
PRD 8.4 asks for a 70 to 90 s 1920x1080 video with burned subtitles, English narration in the builder's cloned voice, and only scenes
that are live. The host is shared and often loaded, which makes live screen recordings drop frames.

## Decision
- Use the host video kit (`vp`): real captures of the live site (`scripts/video/tangkap.py`, GET only) placed on an HTML stage where
  every frame is a pure function of time, rendered frame by frame, then muxed with the narration. Events (typing, clicks, highlights)
  are tied to the time a word is spoken, so a new voice take moves them with it.
- Landscape only. The short cut for progress posts is cut from the same master by `finish.sh`, not rendered separately.
- Loudness is set after mixing by `finish.sh` (the kit mixes to -14 LUFS; the entry standard is -16 to -17).
- Two mixes: with music (CC BY, credited) and without.
- The end card carries a shortened disclaimer set in `scripts/video/work/stage.html` (AI voice label, independence line, and
  "No swaps, no custody, no advice"), not the full `disclaimer.full` text from `config/i18n/en.json`: at 1920 px the full text is
  about 70 words and cannot be read in the few seconds the card is held. The full text reaches viewers through the `skill.md` scene
  and the submission description. This departs from PRD 4.1 (fixed disclaimer from the language file) for v1 only; the v2 render
  reads `disclaimer.full` from the language file and holds it on a card long enough to read.
- The MP4s live in the owner file drop, not in git; the repo keeps the source, and `evidence/video-v1.md` keeps sizes, hashes and
  measurements.

## Consequences
When live numbers change (holder count, token count), capture again and regenerate only the narration line that names them. Scenes for
the Holder Pass, receipts and on-chain notices are added in v2 once the contract is live.
