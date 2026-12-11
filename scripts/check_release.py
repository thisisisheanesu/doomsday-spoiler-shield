"""Safety check for this repository before anything is pushed or published.

    python scripts/check_release.py            # checks the repository this script sits in
    python scripts/check_release.py --root DIR

Fails (exit status 1) when:

* a path is outside the allow-list of what this repository may contain, or matches the
  never-include list (pipeline code, research data, corpus text, media, caches, build output,
  machine-local files);
* a file is over 50 MB;
* a text file contains something that looks like a secret or token, a home-directory path, an
  e-mail address that is not a no-reply or example address, or one of the private literals listed
  in the optional patterns file (one per line; path from --private-patterns or the
  RELEASE_PRIVATE_PATTERNS environment variable; the file itself is never committed).

The repository holds no text copied from the discussion corpus that the lists and models were
measured on: the allow-list admits only code, documentation, the exported word lists and model
files, and this check fails on any other path. It prints counts and paths only, never file
contents, so it is safe to run in front of someone avoiding spoilers.

Standard library only.
"""
from __future__ import annotations

import argparse
import fnmatch
import os
import re
import subprocess
import sys
from pathlib import Path

MAX_BYTES = 50 * 1000 * 1000

# Everything the repository may contain. A path must match one of these globs.
ALLOW = [
    "README.md", "LICENSE", "THIRD_PARTY_NOTICES.md", ".gitignore", ".gitattributes",
    ".github/workflows/demo.yml", ".github/workflows/pages.yml",
    "docs/x_import_guide.md", "docs/x_surface_matrix.md",
    "scripts/check_release.py",
    "lists/**", "models/**",
    "tools/shield_build.mjs", "tools/tester/**", "tools/extension/**", "tools/edge/**",
]

# Never included, wherever they appear (globs on the relative path, or on any path component).
NEVER_PATHS = [
    "src/**", "scripts/*", "tests/**", "data/**", "research/**", "branches/**", "notebooks/**",
    "reports/**", "configs/**",
    "tools/tester/assets-src/owner/**", "tools/tester/assets-src/downloads/**",
    "tools/tester/site/**", "tools/tester/web/dist/**", "tools/tester/web/public/clf/**",
    "tools/tester/web/.tmp-work/**", "tools/tester/legacy/app.js", "tools/tester/legacy/index.html",
    "tools/tester/clf/models/**", "tools/tester/server.py", "tools/tester/crosscheck.py",
    "tools/tester/clf_rescore.py", "tools/tester/clf_options.py", "tools/tester/clf_probe.py",
    "tools/tester/clf_compress.py", "tools/tester/clf_parity.py",
    "tools/extension/dist/**", "tools/extension/dist-test/**", "tools/extension/*.zip",
    "tools/edge/.bin/**", "tools/edge/.bench/**", "tools/edge/supabase/functions/**",
    "tools/edge/supabase/.temp/**",
]
NEVER_COMPONENTS = {
    "node_modules", ".venv", "venv", "__pycache__", ".pytest_cache", ".ruff_cache", ".mypy_cache",
    ".ipynb_checkpoints", "dist-test", "private", "data", "official_plus_reported", "tmp-take", ".tmp-work",
}
NEVER_NAMES = [
    "dists.pkl", "*.pkl", "*.pickle", "*.data", "sym_shape_infer_temp.onnx", "*.pt", "*.bin",
    ".env", ".env.*", "*.pem", "*.key", "*.p12", "id_rsa*", "credentials*", "*.sqlite", "*.db",
    "*.duckdb", "*.zip", "*.tar", "*.gz", "*.7z", "*.mp4", "*.mov", "*.webm", "*.mkv", "*.mp3",
    "*.wav", "*.m4a", "*.opus", "*.ogg", "*.flac", "*.vtt", "*.srt", "*.ass", "*.json3", "*.csv",
    "*.jsonl", "local.yaml", "*official_plus_reported*",
]
# Allowed exceptions to NEVER_NAMES (exact relative paths or globs).
# the kaviri demo script (invented posts) and the full-quality cut of the demo the README links to
NEVER_EXCEPT = ["tools/tester/demo/demo.jsonl", "tools/tester/demo/demo.mp4"]

BINARY_EXT = {".onnx", ".glb", ".hdr", ".png", ".gif", ".jpg", ".jpeg", ".webp", ".woff", ".woff2",
              ".wasm", ".parquet", ".ico", ".mp4"}

SECRET_PATTERNS = {
    "github token": r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b",
    "hugging face token": r"\bhf_[A-Za-z0-9]{30,}\b",
    "openai-style key": r"\bsk-[A-Za-z0-9_-]{20,}\b",
    "aws key id": r"\bAKIA[0-9A-Z]{16}\b",
    "private key block": r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    "slack token": r"\bxox[abprs]-[A-Za-z0-9-]{10,}\b",
    "modal token": r"\b(?:ak|as)-[A-Za-z0-9]{20,}\b",
    "jwt": r"\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\b",
    "google api key": r"\bAIza[0-9A-Za-z_-]{35}\b",
    "stripe key": r"\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}\b",
    "password assignment": r"(?i)\b(?:password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*['\"][^'\"\s]{8,}['\"]",
}
HOME_PATTERNS = {
    "home directory path": r"/home/[A-Za-z0-9._-]+/|/Users/[A-Za-z0-9._-]+/|[A-Za-z]:\\\\Users\\\\",
}
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
EMAIL_OK = re.compile(r"(?i)@(?:users\.noreply\.github\.com|example\.(?:com|org|net)|noreply\.[a-z.]+)$")


def rel_paths(root: Path) -> list[str]:
    """Files git would add (tracked plus untracked, not ignored) when root is a git repository,
    otherwise every file under root except .git."""
    try:
        out = subprocess.run(["git", "-C", str(root), "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
                             check=True, capture_output=True).stdout
        paths = sorted({p for p in out.decode("utf-8", "surrogateescape").split("\0") if p})
        return [p for p in paths if (root / p).is_file()]
    except (OSError, subprocess.CalledProcessError):
        return sorted(str(p.relative_to(root)).replace(os.sep, "/") for p in root.rglob("*")
                      if p.is_file() and ".git" not in p.relative_to(root).parts)


def glob_match(path: str, pattern: str) -> bool:
    """Glob where '*' does not cross '/', and a trailing '/**' matches everything below."""
    if pattern.endswith("/**"):
        base = pattern[:-3]
        return path == base or path.startswith(base + "/") if "*" not in base else \
            any(fnmatch.fnmatchcase("/".join(path.split("/")[:i]), base) for i in range(1, path.count("/") + 1))
    rx = re.escape(pattern).replace(r"\*", "[^/]*").replace(r"\?", "[^/]")
    return re.fullmatch(rx, path) is not None


def private_literals(path: str | None) -> list[str]:
    if not path:
        return []
    p = Path(path)
    if not p.is_file():
        return []
    return [ln.strip() for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    ap.add_argument("--private-patterns", default=os.environ.get("RELEASE_PRIVATE_PATTERNS"))
    args = ap.parse_args()
    root = args.root.resolve()
    paths = rel_paths(root)
    literals = private_literals(args.private_patterns)
    compiled = {k: re.compile(v) for k, v in {**SECRET_PATTERNS, **HOME_PATTERNS}.items()}

    counts: dict[str, int] = {}
    failed_paths: dict[str, list[str]] = {}

    def fail(kind: str, path: str) -> None:
        counts[kind] = counts.get(kind, 0) + 1
        failed_paths.setdefault(kind, []).append(path)

    total_bytes = 0
    text_files = 0
    for rel in paths:
        full = root / rel
        size = full.stat().st_size
        total_bytes += size
        parts = rel.split("/")
        name = parts[-1]
        if not any(glob_match(rel, g) for g in ALLOW):
            fail("path outside the allow-list", rel)
        if any(glob_match(rel, g) for g in NEVER_PATHS) and rel != "scripts/check_release.py":
            fail("never-include path", rel)
        if NEVER_COMPONENTS.intersection(parts[:-1]):
            fail("never-include directory", rel)
        if any(fnmatch.fnmatchcase(name, g) for g in NEVER_NAMES) and not any(glob_match(rel, g) for g in NEVER_EXCEPT):
            fail("never-include file type", rel)
        if size > MAX_BYTES:
            fail("file over 50 MB", rel)
        if full.suffix.lower() in BINARY_EXT:
            continue
        data = full.read_bytes()
        if b"\0" in data[:8192]:
            fail("unexpected binary file", rel)
            continue
        text = data.decode("utf-8", "replace")
        text_files += 1
        for kind, rx in compiled.items():
            if rx.search(text):
                fail(kind, rel)
        for m in ([] if name == "package-lock.json" else EMAIL.finditer(text)):
            if not EMAIL_OK.search(m.group(0)):
                fail("e-mail address", rel)
                break
        low = text.lower()
        if any(lit.lower() in low for lit in literals):
            fail("private literal", rel)

    print(f"files checked: {len(paths)} ({text_files} text), {total_bytes / 1e6:.1f} MB")
    print(f"private literal patterns loaded: {len(literals)}")
    if not counts:
        print("PASS: 0 problems")
        return 0
    for kind, n in sorted(counts.items()):
        print(f"FAIL {kind}: {n} file(s)")
        for p in failed_paths[kind][:20]:
            print(f"    {p}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
