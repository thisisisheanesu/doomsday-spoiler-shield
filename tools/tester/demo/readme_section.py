"""Write the README's demo section between its markers (adds the section if it is missing).

    python tools/tester/demo/readme_section.py
"""
from __future__ import annotations

import re
from pathlib import Path

README = Path(__file__).resolve().parents[3] / "README.md"
START, END = "<!-- tester-demo:start -->", "<!-- tester-demo:end -->"
BLOCK = f"""{START}
## Demo

[![The tester checking invented posts as they are typed in: everyday posts are shown, a made-up joke theory about the upcoming film is blacked out as Hidden, every click of Add post sends lightning across the mask, hovering a hidden row makes the mask go dark, and a peek reveals the post while the words that caused it stay hidden](tools/tester/demo/demo.gif)](tools/tester/demo/demo-poster.png)

Filmed by a script with kaviri: kaviri.dev

Every post in the demo is invented (the film posts are obvious jokes and guesses, not leaks), and
the words that caused a block stay hidden. The script is `tools/tester/demo/demo.jsonl`; the
`demo` workflow (`.github/workflows/demo.yml`) films it again whenever the tester changes, and
`tools/tester/demo/record.sh` does the same on a laptop.
{END}"""


def main() -> None:
    text = README.read_text(encoding="utf-8")
    pattern = re.compile(re.escape(START) + r".*?" + re.escape(END), re.S)
    if pattern.search(text):
        new = pattern.sub(lambda _m: BLOCK, text)
    else:
        new = text.rstrip() + "\n\n" + BLOCK + "\n"
    if new != text:
        README.write_text(new, encoding="utf-8")
        print("README demo section updated")
    else:
        print("README demo section unchanged")


if __name__ == "__main__":
    main()
