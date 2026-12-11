"""Smart model files for the tester: copies (or downloads) the two int8 ONNX models, their
tokenisers and the onnxruntime-web runtime into tools/tester/web/public/clf/ under content-hashed
names, and writes tools/tester/web/src/lib/clf/models.json (file names, sizes, thresholds).

    python tools/tester/clf_setup.py                  # after `npm ci` in tools/tester/web
    python tools/tester/clf_setup.py --manifest-only  # only rewrite models.json
    python tools/tester/clf_setup.py --offline        # never download; fail if a file is missing

Where the weights come from (models/models.json):

* models/<key>/onnx/model_int8.onnx in this repository, when present;
* otherwise the Hugging Face repository "<hf_namespace>/<hf_repo>" at "hf_revision", downloaded
  over HTTPS into models/<key>/ (no login: the model repositories are public) and checked
  against the SHA-256 recorded in models/models.json.

`hf_namespace` in models/models.json is the one value to change when the models move.

Thresholds are logits at a 1% ("careful") and 5% ("balanced") false-positive rate on background
comments of the tuning films, fitted on the int8 files' own scores. Standard library only.
Prints file names and sizes only.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MODELS_DIR = ROOT / "models"
CONFIG = MODELS_DIR / "models.json"
PUBLIC = HERE / "web" / "public" / "clf"
MANIFEST = HERE / "web" / "src" / "lib" / "clf" / "models.json"
ORT_DIST = HERE / "web" / "node_modules" / "onnxruntime-web" / "dist"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def hashed_name(data: bytes, stem: str, ext: str) -> str:
    return f"{stem}.{sha256(data)[:10]}{ext}"


def hf_url(cfg: dict, m: dict, path: str) -> str:
    return f"https://huggingface.co/{cfg['hf_namespace']}/{m['hf_repo']}/resolve/{cfg.get('hf_revision', 'main')}/{path}"


def model_bytes(cfg: dict, key: str, offline: bool) -> bytes:
    m = cfg["models"][key]
    local = MODELS_DIR / key / m["onnx"]["path"]
    if not local.is_file():
        if offline:
            raise SystemExit(f"missing {local.relative_to(ROOT)} and --offline was given")
        url = hf_url(cfg, m, m["onnx"]["path"])
        print(f"  downloading {url}")
        local.parent.mkdir(parents=True, exist_ok=True)
        tmp = local.with_suffix(".part")
        with urllib.request.urlopen(url, timeout=120) as r, open(tmp, "wb") as f:
            shutil.copyfileobj(r, f)
        tmp.replace(local)
    data = local.read_bytes()
    if sha256(data) != m["onnx"]["sha256"]:
        raise SystemExit(f"{local.relative_to(ROOT)}: SHA-256 does not match models/models.json")
    return data


def tokeniser_payload(key: str, m: dict) -> bytes:
    path = MODELS_DIR / key / m["tokeniser"]["path"]
    doc = json.loads(path.read_text(encoding="utf-8"))
    if m["tokeniser"]["kind"] == "pieces":
        return json.dumps(doc, separators=(",", ":")).encode()
    vocab = doc["model"]["vocab"]
    out = [""] * len(vocab)
    for tok, i in vocab.items():
        out[i] = tok
    if "" in out:
        raise SystemExit(f"{path.relative_to(ROOT)}: vocabulary ids are not contiguous")
    return json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode()


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--manifest-only", action="store_true", help="write models.json without copying files")
    ap.add_argument("--offline", action="store_true", help="never download weights")
    ap.add_argument("--ort-dist", type=Path, default=ORT_DIST, help="onnxruntime-web dist folder")
    args = ap.parse_args()
    cfg = json.loads(CONFIG.read_text())
    wasm = args.ort_dist / "ort-wasm-simd-threaded.wasm"
    rt_mjs = args.ort_dist / "ort.wasm.bundle.min.mjs"
    if not wasm.is_file():
        raise SystemExit("onnxruntime-web is not installed: run `npm ci` in tools/tester/web")
    write = not args.manifest_only
    if write:
        if PUBLIC.exists():
            shutil.rmtree(PUBLIC)
        PUBLIC.mkdir(parents=True)

    def put(data: bytes, stem: str, ext: str) -> str:
        name = hashed_name(data, stem, ext)
        if write:
            (PUBLIC / name).write_bytes(data)
        return name

    # The runtime is copied as static files, not bundled: Vite's worker detection recurses on the
    # self-referencing worker URL inside ort.wasm.bundle.min.mjs.
    rt_js = put(rt_mjs.read_bytes(), "ort.wasm.bundle.min", ".mjs")
    wasm_bytes = wasm.read_bytes()
    rt_wasm = put(wasm_bytes, "ort-wasm-simd-threaded", ".wasm")
    manifest: dict = {"run": cfg["run"], "mask_url": "clf/mask.json", "runtime_js": f"clf/{rt_js}",
                      "runtime_wasm": f"clf/{rt_wasm}", "runtime_bytes": len(wasm_bytes), "models": {}}
    for key, m in cfg["models"].items():
        if args.manifest_only:
            name = f"{key}-int8.{m['onnx']['sha256'][:10]}.onnx"
            nbytes = m["onnx"]["bytes"]
        else:
            data = model_bytes(cfg, key, args.offline)
            name, nbytes = put(data, f"{key}-int8", ".onnx"), len(data)
        tok = tokeniser_payload(key, m)
        tok_name = put(tok, f"{key}-{m['tokeniser']['kind']}", ".json")
        manifest["models"][key] = {
            "label": m["label"], "tag": m["tag"], "params": m["params"],
            "model": f"clf/{name}", "model_bytes": nbytes,
            "tokeniser": {"kind": m["tokeniser"]["kind"], "url": f"clf/{tok_name}", "bytes": len(tok)},
            "thresholds": dict(m["thresholds"]),
        }
        print(f"  clf/{name}  {nbytes / 1e6:.1f} MB   clf/{tok_name}  {len(tok) / 1e3:.0f} kB")
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps(manifest, indent=1) + "\n")
    print(f"wrote {MANIFEST.relative_to(ROOT)}" + ("" if args.manifest_only else f" and {PUBLIC.relative_to(ROOT)}/"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
