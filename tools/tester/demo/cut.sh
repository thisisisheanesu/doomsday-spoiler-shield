#!/bin/sh
# Cut the README GIF and a poster frame from a kaviri take.
#   sh tools/tester/demo/cut.sh take.mp4 out_dir
set -eu
IN="$1"
OUT="$2"
dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 -i "$IN")
# 600 px wide, 5 frames a second, played 1.7 times faster, one palette for the whole take and only
# the changed rectangle stored per frame. The 3D mask moves in every frame, so it dominates the size.
ffmpeg -nostdin -v error -y -i "$IN" -vf \
  "setpts=PTS/1.7,fps=5,scale=600:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" \
  -loop 0 "$OUT/demo.gif"
# The poster is the last moment: the feed after the peek, with the mask beside it.
t=$(awk -v d="$dur" 'BEGIN { printf "%.2f", (d > 2) ? d - 1.2 : 0 }')
ffmpeg -nostdin -v error -y -ss "$t" -i "$IN" -frames:v 1 -vf "scale=1100:-1:flags=lanczos" "$OUT/demo-poster.png"
