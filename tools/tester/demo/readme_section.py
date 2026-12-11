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

[![The tester checking invented posts as they are typed in: everyday posts are shown, a made-up joke theory about the upcoming film is blacked out as Hidden, every click of Add post sends lightning across the mask, hovering a hidden row makes the mask go dark, and a peek reveals the post while the words that caused it stay hidden](tools/tester/demo/demo.gif)](tools/tester/demo/demo.mp4)

Filmed by a script with kaviri: [kaviri.dev](https://kaviri.dev)

The GIF is re-filmed automatically by the [`demo` workflow](.github/workflows/demo.yml) whenever the
tester changes, using the [kaviri GitHub action](https://github.com/kaviridev/kaviri). Click the GIF, or
open [`demo.mp4`](tools/tester/demo/demo.mp4), for the full-quality video.

Every post in the demo is invented (the film posts are obvious jokes and guesses, not leaks), and
the words that caused a block stay hidden. The script is `tools/tester/demo/demo.jsonl`, and
`tools/tester/demo/record.sh` films it on a laptop the same way the workflow does.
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
