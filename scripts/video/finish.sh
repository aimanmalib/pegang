#!/usr/bin/env bash
# Final pass over the vp output: loudness to the entry standard (-16.5 LUFS integrated, true peak <= -1.5 dBTP, video stream copied)
# and a short cut for progress posts (segments listed in garis.json video.short, under 30 s). Prints the measurements used in
# evidence/video-v2.md and evidence/video-v3.md.
# Usage: bash scripts/video/finish.sh <in-dir> <out-dir>     (in-dir holds the vp MP4s: the vp file drop)
# PRE, NAME and CUT may be given in the environment (a runner without python3, such as the ffmpeg image used by `berat`).
set -euo pipefail
IN=$1 OUT=$2
G="$(dirname "$0")/garis.json"
PRE=${PRE:-$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['video']['awalan_filedrop'])" "$G")}
NAME=${NAME:-$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['video']['nama'])" "$G")}
CUT=${CUT:-$(python3 -c "
import json,sys;print(' '.join(f'{a} {b}' for a,b in json.load(open(sys.argv[1]))['video']['short']))" "$G")}
read -r A0 A1 B0 B1 C0 C1 <<<"$CUT"
LN="loudnorm=I=-16.5:TP=-2:LRA=11,aresample=48000"
LNS="loudnorm=I=-16.3:TP=-2:LRA=11,aresample=48000"
measure() { ffmpeg -hide_banner -nostats -i "$1" -af ebur128=peak=true -f null - 2>&1 | grep -E "^\s+(I|Peak):" | tr -s ' ' | tr '\n' ' '; }
for mix in tanpa-muzik muzik; do
  src="$IN/$PRE$NAME-desktop-16x9-$mix.mp4"
  dst="$OUT/$PRE$NAME-final-$mix.mp4"
  ffmpeg -v error -y -i "$src" -c:v copy -af "$LN" -c:a aac -b:a 192k -shortest "$dst"
  short="$OUT/$PRE$NAME-short-$mix.mp4"
  ffmpeg -v error -y -i "$src" -filter_complex \
    "[0:v]trim=$A0:$A1,setpts=PTS-STARTPTS[v0];[0:a]atrim=$A0:$A1,asetpts=PTS-STARTPTS[a0];\
[0:v]trim=$B0:$B1,setpts=PTS-STARTPTS[v1];[0:a]atrim=$B0:$B1,asetpts=PTS-STARTPTS[a1];\
[0:v]trim=$C0:$C1,setpts=PTS-STARTPTS[v2];[0:a]atrim=$C0:$C1,asetpts=PTS-STARTPTS[a2];\
[v0][a0][v1][a1][v2][a2]concat=n=3:v=1:a=1[v][c];[c]$LNS[a]" -map "[v]" -map "[a]" -c:v libx264 -crf 20 -preset medium -pix_fmt yuv420p \
    -c:a aac -b:a 192k "$short"
  for f in "$dst" "$short"; do
    printf '%s | ' "$(basename "$f")"
    ffprobe -v error -show_entries stream=codec_type,width,height,duration -of csv=p=0 "$f" | tr '\n' ' '
    printf '| '; measure "$f"; echo
  done
done
