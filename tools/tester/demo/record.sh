#!/usr/bin/env bash
# Re-film the tester demo on a laptop, the same way .github/workflows/demo.yml does in CI:
# build the web app if needed, build the static site, serve it, film tools/tester/demo/demo.jsonl
# with kaviri, then cut the README GIF and its poster frame and refresh the README's demo section.
#
#   tools/tester/demo/record.sh            # REBUILD=1 forces a fresh web build
#
# Needs: kaviri (on PATH, or KAVIRI=/path/to/kaviri; https://kaviri.dev), node and npm, ffmpeg,
# curl and python3 (standard library only). Extra recorder flags go in KAVIRI_ARGS.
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
TAKE_TMP="$ROOT/$DEMO/tmp-take"
mkdir -p "$TAKE_TMP"
trap 'kill "$SERVER" 2>/dev/null || true; rm -rf "$TAKE_TMP"' EXIT
for _ in $(seq 1 80); do curl -sf "http://127.0.0.1:$PORT/" >/dev/null && break; sleep 0.25; done

# kaviri's browser runs without a GPU; this lets WebGL fall back to software so the 3D mask is
# filmed (without it the page shows its static poster instead, which is also fine).
export KAVIRI_CHROMIUM_ARGS="${KAVIRI_CHROMIUM_ARGS:-} --enable-unsafe-swiftshader"
# shellcheck disable=SC2086
TMPDIR="$TAKE_TMP" "$KAVIRI" record --script "$DEMO/demo.jsonl" --out "$DEMO/demo.mp4" \
  --preset readme --background none --scale 1 --slowmo 2 ${KAVIRI_ARGS:-}

sh "$DEMO/cut.sh" "$DEMO/demo.mp4" "$DEMO"
"$PY" "$DEMO/readme_section.py"
ls -lh "$DEMO/demo.gif" "$DEMO/demo-poster.png"
