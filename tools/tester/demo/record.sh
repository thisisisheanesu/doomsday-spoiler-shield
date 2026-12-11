#!/usr/bin/env bash
# Re-film the tester demo on a laptop, the same way .github/workflows/demo.yml does in CI:
# build the web app if needed, build the static site, serve it, film tools/tester/demo/demo.jsonl
# with kaviri, then cut the README GIF, the full-quality MP4 and the poster frame and refresh the
# README's demo section.
#
#   tools/tester/demo/record.sh            # REBUILD=1 forces a fresh web build
#
# Needs: kaviri (on PATH, or KAVIRI=/path/to/kaviri; https://kaviri.dev), node and npm, ffmpeg,
# curl and python3 (standard library only); gifsicle, when present, makes the GIF smaller. Extra
# recorder flags go in KAVIRI_ARGS; SCALE and SLOWMO override the capture.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"
DEMO=tools/tester/demo
PORT=8777
PY="${PYTHON:-python3}"

KAVIRI="${KAVIRI:-$(command -v kaviri || true)}"
[ -n "$KAVIRI" ] || { echo "kaviri not found: install it (https://kaviri.dev) or set KAVIRI" >&2; exit 1; }
command -v ffmpeg >/dev/null || { echo "ffmpeg not found" >&2; exit 1; }

if [ "${REBUILD:-0}" = 1 ] || [ ! -f tools/tester/web/dist/index.html ]; then
  (cd tools/tester/web && npm ci)
  "$PY" tools/tester/clf_setup.py
  (cd tools/tester/web && npm run build)
fi
"$PY" tools/tester/build_static.py

if curl -sf "http://127.0.0.1:$PORT/" >/dev/null 2>&1; then
  echo "port $PORT is already in use; stop whatever serves it and run again" >&2
  exit 1
fi
"$PY" -m http.server "$PORT" --bind 127.0.0.1 --directory tools/tester/site >/dev/null 2>&1 &
SERVER=$!
# The frame spool goes to a visible folder on disk: snap Chromium cannot use a hidden one, and
# /tmp is often a small tmpfs.
TAKE_TMP="${TAKE_TMP:-$ROOT/$DEMO/tmp-take}"
mkdir -p "$TAKE_TMP"
trap 'kill "$SERVER" 2>/dev/null || true; rm -rf "$TAKE_TMP"' EXIT
for _ in $(seq 1 80); do curl -sf "http://127.0.0.1:$PORT/" >/dev/null && break; sleep 0.25; done

# kaviri's browser runs without a GPU; this lets WebGL fall back to software so the 3D mask is
# filmed (without it the page shows its static poster instead, which is also fine).
export KAVIRI_CHROMIUM_ARGS="${KAVIRI_CHROMIUM_ARGS:-} --enable-unsafe-swiftshader"
# Captured at 2x (the readme preset's own scale): the camera zooms in on the composer and the mask,
# and a 1x capture goes soft as soon as it does. Software WebGL paints a 2x frame slowly, so the
# page's clock runs SLOWMO times slower while filming, which gives the GIF real frames, not repeats.
# The raw take is take.mp4 (not committed); cut.sh makes demo.gif, demo.mp4 and the poster from it.
# shellcheck disable=SC2086
TMPDIR="$TAKE_TMP" "$KAVIRI" record --script "$DEMO/demo.jsonl" --out "$DEMO/take.mp4" \
  --preset readme --background none --scale "${SCALE:-2}" --slowmo "${SLOWMO:-4}" ${KAVIRI_ARGS:-}

sh "$DEMO/cut.sh" "$DEMO/take.mp4" "$DEMO"
"$PY" "$DEMO/readme_section.py"
ls -lh "$DEMO/demo.gif" "$DEMO/demo.mp4" "$DEMO/demo-poster.png"
