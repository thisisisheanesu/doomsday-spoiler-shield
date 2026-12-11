#!/bin/sh
# Cut the README GIF, the full-quality MP4 and a poster frame from a kaviri take.
#   sh tools/tester/demo/cut.sh take.mp4 out_dir
#
# demo.gif         what the README shows (GitHub plays a GIF inline, but not a video kept in the
#                  repository). GIF_FPS frames a second (default 10: the 2x take holds about 8
#                  real frames a second of page time, so more would only repeat frames) at
#                  GIF_SPEED times real speed (default 1.25, raised only if the GIF would run past
#                  GIF_MAX_SECONDS, default 40). One 256-colour palette built from the pixels that
#                  change between frames (stats_mode=diff), so the dark gradients and the mask get
#                  the colours rather than the static panels; a fine ordered dither (bayer, scale
#                  5), whose fixed pattern does not crawl from frame to frame the way an
#                  error-diffusion dither does, which keeps the gradients calm and the file small;
#                  only the changed rectangle stored per frame; then gifsicle -O3 --lossy (when it
#                  is installed, or GIFSICLE=path). Above about 40 the lossy pass smears streaks
#                  into the dark panels, so the size is met by width instead: the first of
#                  GIF_WIDTHS (default "960 880 800 720") under GIF_MAX_BYTES (default 8000000,
#                  under GitHub's 10 MB image limit) is kept.
# demo.mp4         the full-quality video the GIF links to: the take re-encoded (H.264, 30 fps,
#                  the take's own size, fast start) for a browser to play.
# demo-poster.png  the last frame: the camera has pulled back, so the peeked post, its reason
#                  line and the mask are all in shot.
set -eu
IN="$1"
OUT="$2"
FPS="${GIF_FPS:-10}"
SPEED="${GIF_SPEED:-1.25}"
MAX_SECONDS="${GIF_MAX_SECONDS:-40}"
MAX="${GIF_MAX_BYTES:-8000000}"
WIDTHS="${GIF_WIDTHS:-960 880 800 720}"
LOSSY="${GIF_LOSSY:-30}"
GIFSICLE="${GIFSICLE:-$(command -v gifsicle || true)}"
dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 -i "$IN")
src_w=$(ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 -i "$IN")
SPEED=$(awk -v d="$dur" -v s="$SPEED" -v m="$MAX_SECONDS" 'BEGIN { if (d / s > m) s = d / m; printf "%.3f", s }')

gif() { # width
  if [ "$1" -ge "$src_w" ]; then scale=""; else scale="scale=$1:-2:flags=lanczos,"; fi
  ffmpeg -nostdin -v error -y -i "$IN" -vf \
    "setpts=PTS/$SPEED,fps=$FPS,${scale}split[a][b];[a]palettegen=max_colors=256:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" \
    -loop 0 "$OUT/demo.gif"
  if [ -n "$GIFSICLE" ]; then
    "$GIFSICLE" -O3 --lossy="$LOSSY" --no-comments -o "$OUT/demo.gif.tmp" "$OUT/demo.gif"
    mv "$OUT/demo.gif.tmp" "$OUT/demo.gif"
  fi
  wc -c < "$OUT/demo.gif" | tr -d ' '
}

size=0
for w in $WIDTHS; do
  [ "$w" -le "$src_w" ] || w="$src_w"
  size=$(gif "$w")
  echo "demo.gif: ${w} px, ${FPS} fps, ${SPEED}x, $size bytes${GIFSICLE:+, gifsicle --lossy=$LOSSY}"
  [ "$size" -gt "$MAX" ] || break
done
[ "$size" -le "$MAX" ] || echo "warning: demo.gif is still over $MAX bytes" >&2

ffmpeg -nostdin -v error -y -i "$IN" -an -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p \
  -movflags +faststart "$OUT/demo.mp4"

ffmpeg -nostdin -v error -y -sseof -0.2 -i "$IN" -frames:v 1 -update 1 "$OUT/demo-poster.png"
