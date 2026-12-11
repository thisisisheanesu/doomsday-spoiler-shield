"""Build the tester as a static site that needs no server: tools/tester/site/.

    python tools/tester/build_static.py                # writes tools/tester/site/
    python tools/tester/build_static.py --size 10000   # smaller lists (faster to load)

Standard library only. Everything it needs is in this repository:

* the built web app, tools/tester/web/dist/ (`npm ci`, `python tools/tester/clf_setup.py`, then
  `npm run build` in tools/tester/web; see tools/tester/README.md);
* the compact word lists in lists/compact/ (rank and kind per keyword, the top 100,000 of each
  ranked list, the same format the app and matcher.js read);
* the optional add-on lists in lists/addons/ (cast names, cast names including everyday words,
  generic spoiler vocabulary);
* the smart model's entity mask set, lists/compact/mask.json.

The site holds list content (spoiler-bearing words). This script prints file names, counts and
sizes, never keywords.
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LISTS = ROOT / "lists"
COMPACT = LISTS / "compact"
DIST = HERE / "web" / "dist"
DEFAULT_EVENT = "avengers_doomsday"
MAX_SIZE = 100_000

# Add-on files (lists/addons/<event>/...): name -> file, per profile or shared by every profile.
PER_PROFILE = {"cast": "cast_surnames.json", "cast_aggressive": "cast_surnames_aggressive.json"}
SHARED = {"generic": "generic_vocabulary.json"}


def _terms(path: Path) -> list[str] | None:
    """The "terms" of an add-on file as strings, de-duplicated in order; None when unreadable."""
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
        out, seen = [], set()
        for t in doc["terms"]:
            term = t["term"] if isinstance(t, dict) else t
            if isinstance(term, str) and term.strip() and term not in seen:
                seen.add(term)
                out.append(term)
        return out or None
    except (OSError, ValueError, KeyError, TypeError):
        return None


def addons(event: str, profiles: list[str]) -> dict[str, dict[str, list[str]]]:
    base = LISTS / "addons" / event
    shared = {name: _terms(base / fn) for name, fn in SHARED.items()}
    out: dict[str, dict[str, list[str]]] = {}
    for prof in profiles:
        got = {name: t for name, fn in PER_PROFILE.items() if (t := _terms(base / prof / fn))}
        got.update({name: t for name, t in shared.items() if t})
        if got:
            out[prof] = got
    return out


def truncate(doc: dict, size: int) -> dict:
    if doc["n"] <= size:
        return doc
    out = dict(doc, n=size, keywords=doc["keywords"][:size], kind=doc["kind"][:size])
    if "rank" in doc:
        out["rank"] = doc["rank"][:size]
    return out


def write_json(path: Path, doc: dict) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return path.stat().st_size


def build(out: Path, event: str, size: int) -> None:
    index_path = COMPACT / "index.json"
    if not index_path.is_file():
        raise SystemExit(f"no compact lists at {COMPACT.relative_to(ROOT)}")
    if not (DIST / "index.html").is_file():
        raise SystemExit("the web app is not built: run `npm ci && npm run build` in tools/tester/web")
    compact_index = json.loads(index_path.read_text())
    if compact_index.get("event") != event:
        raise SystemExit(f"lists/compact holds {compact_index.get('event')!r}, not {event!r}")
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(DIST, out)
    total = 0
    index: dict[str, list[str]] = {}
    for profile, presets in compact_index["profiles"].items():
        for preset in presets:
            doc = truncate(json.loads((COMPACT / profile / f"{preset}.json").read_text(encoding="utf-8")), size)
            nbytes = write_json(out / "lists" / profile / f"{preset}.json", doc)
            index.setdefault(profile, []).append(preset)
            total += nbytes
            print(f"  lists/{profile}/{preset}.json  {doc['n']:,} keywords  {nbytes / 1e6:.1f} MB")
    addon_index: dict[str, dict[str, int]] = {}
    for profile, got in addons(event, list(index)).items():
        for name, terms in got.items():
            doc = {"v": 1, "addon": name, "profile": profile, "n": len(terms), "keywords": terms}
            nbytes = write_json(out / "lists" / "addons" / profile / f"{name}.json", doc)
            addon_index.setdefault(profile, {})[name] = len(terms)
            total += nbytes
            print(f"  lists/addons/{profile}/{name}.json  {len(terms):,} terms  {nbytes / 1e3:.1f} kB")
    max_size = min(size, int(compact_index.get("max_size", size)))
    (out / "lists" / "index.json").write_text(json.dumps({"v": 1, "event": event, "max_size": max_size,
                                                          "profiles": index, "addons": addon_index}, indent=1))
    mask = COMPACT / "mask.json"
    if mask.is_file():
        (out / "clf").mkdir(parents=True, exist_ok=True)
        shutil.copyfile(mask, out / "clf" / "mask.json")
        n = json.loads(mask.read_text(encoding="utf-8"))["n"]
        print(f"  clf/mask.json  {n:,} keywords")
    models = [f for f in (out / "clf").glob("*.onnx")] if (out / "clf").is_dir() else []
    if not models:
        print("  note: no smart model files in the build (run tools/tester/clf_setup.py before `npm run build`);"
              " the word list still works")
    site_bytes = sum(f.stat().st_size for f in out.rglob("*") if f.is_file())
    print(f"wrote {out.relative_to(ROOT)}: lists {total / 1e6:.1f} MB, whole site {site_bytes / 1e6:.1f} MB")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=HERE / "site")
    ap.add_argument("--event", default=DEFAULT_EVENT)
    ap.add_argument("--size", type=int, default=MAX_SIZE)
    args = ap.parse_args()
    build(args.out.resolve(), args.event, args.size)


if __name__ == "__main__":
    sys.exit(main())
