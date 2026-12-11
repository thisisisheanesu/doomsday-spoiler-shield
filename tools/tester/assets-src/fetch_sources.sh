#!/bin/sh
# Download the CC0 source textures and HDRI the mask asset is built from (Poly Haven, no login).
#   sh tools/tester/assets-src/fetch_sources.sh
# Files land in tools/tester/assets-src/downloads/ (not committed; see ../ASSETS.md for provenance).
set -eu
cd "$(dirname "$0")"
mkdir -p downloads
B=https://dl.polyhaven.org/file/ph-assets
get() { [ -s "downloads/$2" ] || curl -sfL -m 120 -o "downloads/$2" "$1"; echo "downloads/$2"; }
for m in diff rough nor_gl ao; do
  get "$B/Textures/jpg/2k/metal_plate_02/metal_plate_02_${m}_2k.jpg" "metal_plate_02_${m}_2k.jpg"
  get "$B/Textures/jpg/2k/poly_wool_herringbone/poly_wool_herringbone_${m}_2k.jpg" "poly_wool_herringbone_${m}_2k.jpg"
done
get "$B/HDRIs/hdr/1k/ferndale_studio_07_1k.hdr" "ferndale_studio_07_1k.hdr"
