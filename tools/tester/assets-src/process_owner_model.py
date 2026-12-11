"""Turn the owner-supplied mask model into the web asset the tester loads.

    python3 tools/tester/assets-src/process_owner_model.py

Input:  tools/tester/assets-src/owner/doctor_dooms_mask.zip (the Sketchfab glTF download:
        scene.gltf, scene.bin, textures/, license.txt). The originals are never modified.
Output: tools/tester/web/public/models/mask.glb

Steps: unpack to a temporary folder, re-encode every texture as WebP with ffmpeg (normal maps at a
higher quality), rewrite the glTF to reference them through EXT_texture_webp, then compress the
geometry with Meshopt using gltf-transform (a dev dependency in tools/tester/web). Textures stay at
their source size (1024 px); nothing is upscaled. Credits from license.txt are printed so they can
be checked against ../ASSETS.md and the page's credit line.

Needs: python3, ffmpeg built with libwebp, node with tools/tester/web/node_modules installed.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE / "owner" / "doctor_dooms_mask.zip"
WEB = HERE.parent / "web"
OUT = WEB / "public" / "models" / "mask.glb"


def webp(src: Path, dst: Path, quality: int) -> None:
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(src), "-c:v", "libwebp",
                    "-quality", str(quality), "-compression_level", "6", str(dst)], check=True)


def main() -> int:
    if not SRC.is_file():
        print(f"missing {SRC}", file=sys.stderr)
        return 1
    with tempfile.TemporaryDirectory(dir=HERE) as tmp:
        work = Path(tmp)
        with zipfile.ZipFile(SRC) as z:
            for name in z.namelist():
                target = (work / name).resolve()
                if not target.is_relative_to(work.resolve()):
                    raise SystemExit(f"unsafe path in zip: {name}")
            z.extractall(work)
        lic = (work / "license.txt").read_text(encoding="utf-8", errors="replace")
        print(lic.strip())
        gltf = json.loads((work / "scene.gltf").read_text())
        for img in gltf["images"]:
            src = work / img["uri"]
            dst = src.with_suffix(".webp")
            webp(src, dst, 92 if "normal" in src.name else 86)
            img["uri"] = str(dst.relative_to(work))
            img["mimeType"] = "image/webp"
        for tex in gltf["textures"]:
            source = tex.pop("source")
            tex.setdefault("extensions", {})["EXT_texture_webp"] = {"source": source}
        for key in ("extensionsUsed", "extensionsRequired"):
            gltf[key] = sorted(set(gltf.get(key, [])) | {"EXT_texture_webp"})
        (work / "scene.webp.gltf").write_text(json.dumps(gltf))
        OUT.parent.mkdir(parents=True, exist_ok=True)
        cli = WEB / "node_modules" / ".bin" / "gltf-transform"
        subprocess.run([str(cli), "meshopt", str(work / "scene.webp.gltf"), str(OUT), "--level", "medium"],
                       check=True)
    print(f"wrote {OUT.relative_to(HERE.parent)}  {OUT.stat().st_size / 1e6:.2f} MB")
    return 0


if __name__ == "__main__":
    shutil.which("ffmpeg") or sys.exit("ffmpeg not found")
    sys.exit(main())
